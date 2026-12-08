/**
 * Help for a player who is stuck (owner spec, Stage 4.5): standing about with no progress for a long while shows the way
 * to the next goal (a marker on screen, the route on the map); "I'm stuck" in the pause menu shows it at once; Game
 * settings → Help when stuck turns it off.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

/** Room A (inside x 3..8) with the start and the red key, room B (inside x 10..15) with the exit, a red door between. */
async function twoRooms(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Stuck', 'empty');
    sfm.createRoom(2, 2, 8, 8);
    sfm.createRoom(9, 2, 8, 8);
    sfm.placeDoor(9, 5, { key: 'red' });
    sfm.placePlayerStart(4, 4, 0);
    sfm.placeThing(6, 7, 'key_red');
    sfm.placeThing(14, 5, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

const stuck = (page: Page) => page.evaluate(() => window.sfm.play.state()!.stuck ?? null);

test('standing still shows the way to the next goal; "I’m stuck" draws the path on the map; the switch turns it off', async ({ page }) => {
  const errors = collectErrors(page);
  await twoRooms(page);
  await play(page);
  // A minute in, nothing yet.
  await page.evaluate(() => window.sfm.play.simulate({}, 60));
  expect(await stuck(page)).toBeNull();
  await expect(page.getByTestId('play-stuck')).toHaveCount(0);
  // Two and a half minutes without a step towards it: the key's marker and the line under the compass.
  await page.evaluate(() => window.sfm.play.simulate({}, 95));
  expect(await stuck(page)).toMatchObject({ kind: 'key', label: 'the red key', floor: 0, asked: false });
  await expect(page.getByTestId('play-stuck')).toContainText('the red key');
  await expect(page.locator('[data-testid="play-marker"][data-objective="stuck"]')).toBeVisible();

  // Taking the key is progress: the help goes until the player is stuck again.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(6.5, 7.5);
    p.simulate({}, 2);
  });
  expect(await page.evaluate(() => window.sfm.play.state()!.keys)).toContain('red');
  expect(await stuck(page)).toBeNull();
  await expect(page.getByTestId('play-stuck')).toHaveCount(0);

  // "I'm stuck": the map opens with the way to the red door drawn on it.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-stuck-help').click();
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await expect(page.getByTestId('automap')).toBeVisible();
  await expect(page.getByTestId('automap-way')).toContainText('the red door');
  await expect.poll(async () => Number(await page.getByTestId('automap-canvas').getAttribute('data-route'))).toBeGreaterThan(2);
  expect(await stuck(page)).toMatchObject({ kind: 'door', label: 'the red door', x: 9.5, y: 5.5, asked: true });
  await page.getByTestId('automap').click();
  await expect(page.getByTestId('automap')).toHaveCount(0);

  // Game settings → Help when stuck, off: no help however long, and no "I'm stuck".
  await page.evaluate(() => window.sfm.play.stop());
  await page.getByTestId('open-game-settings').click();
  const toggle = page.getByTestId('gs-stuck-help');
  await expect(toggle).toBeChecked();
  await page.locator('label.toggle', { has: toggle }).click();
  await expect(toggle).not.toBeChecked();
  await page.getByTestId('game-settings-done').click();
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.stuckHelp)).toBe(false);
  await play(page);
  await page.evaluate(() => window.sfm.play.simulate({}, 200));
  expect(await stuck(page)).toBeNull();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await expect(page.getByTestId('play-stuck-help')).toHaveCount(0);
  expect(errors).toEqual([]);
});
