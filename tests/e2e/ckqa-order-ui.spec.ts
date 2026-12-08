/**
 * CKQA: Block 7 numbering in the real editor. Checkpoints placed out of order are numbered by the way through on
 * their own; typing a number in a checkpoint's Properties switches the map to "Numbers as you set them", which is
 * shown there with a way back ("Number by the player's path again"), and the way back numbers by the path again.
 * Undo brings the typed numbers back. The numbers in the game agree with the editor's every time.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors } from './helpers';

/** Checkpoint x (cell) → its stored number. */
const numbers = (page: Page) =>
  page.evaluate(() => {
    const out: Record<string, number> = {};
    for (const f of window.sfm.getLevel()!.floors)
      for (const t of f.things) if (t.type === 'checkpoint') out[String(Math.floor(t.x))] = t.props.order as number;
    return out;
  });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
});

test('typed number → "Numbers as you set them" shown with a way back; the way back numbers by the path; undo brings the typed ones back', async ({ page }) => {
  const errors = collectErrors(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Order UI', 'empty');
    sfm.createRoom(2, 2, 40, 8, { roomHeight: 16 });
    sfm.placePlayerStart(4, 5, 0);
    sfm.placeThing(38, 5, 'exit');
    // Far one first, then near, then middle.
    sfm.placeThing(30, 5, 'checkpoint');
    sfm.placeThing(10, 5, 'checkpoint');
    sfm.placeThing(20, 5, 'checkpoint');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // The live numbering runs by itself (a short wait after the last edit).
  await expect.poll(() => numbers(page), { timeout: 5000 }).toEqual({ '10': 1, '20': 2, '30': 3 });
  await expect(page.getByTestId('map-cp-order')).toHaveCount(0);

  // Select the far checkpoint and type 1 in its Properties.
  await page.evaluate(() => {
    window.sfm.setTool('select');
    window.sfm.setView({ zoom: 20, x: 0, y: 0 });
  });
  await clickCell(page, 30, 5);
  await expect(page.getByTestId('prop-checkpoint-name')).toHaveText('Checkpoint 3');
  const field = page.getByTestId('prop-checkpoint-order').locator('input');
  await field.fill('1');
  await field.press('Enter');
  await expect(page.getByTestId('cp-order-manual')).toBeVisible();
  await expect(page.getByTestId('cp-order-manual')).toContainText('Numbers as you set them');
  await expect.poll(() => numbers(page)).toEqual({ '30': 1, '10': 2, '20': 3 });
  // Another edit later (the live numbering's wait passes): the typed numbers stay.
  await page.evaluate(() => window.sfm.placeThing(36, 7, 'pickup_health'));
  await page.waitForTimeout(800);
  await expect.poll(() => numbers(page)).toEqual({ '30': 1, '10': 2, '20': 3 });

  // The way back.
  await clickCell(page, 30, 5);
  await page.getByTestId('cp-order-by-path').click();
  await expect.poll(() => numbers(page)).toEqual({ '10': 1, '20': 2, '30': 3 });
  await expect(page.getByTestId('cp-order-manual')).toHaveCount(0);
  await expect(page.getByTestId('prop-checkpoint-name')).toHaveText('Checkpoint 3');

  // Undo: the typed numbers are back, and the note with them.
  await page.evaluate(() => window.sfm.undo());
  await expect.poll(() => numbers(page)).toEqual({ '30': 1, '10': 2, '20': 3 });
  await expect(page.getByTestId('cp-order-manual')).toBeVisible();
  expect(errors).toEqual([]);
});
