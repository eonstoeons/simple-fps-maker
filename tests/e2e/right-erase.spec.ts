/**
 * Right-click erase: a switch under the map (and in Settings). Off at first, so a right-click opens the
 * map's menu as before; on, holding the right mouse button and dragging erases cells, as one undo step.
 */
import { expect, test } from '@playwright/test';
import { cell, cellPoint, collectErrors } from './helpers';

test('right-click erase is off at first; turned on, a right-button drag erases cells and Shift + right-click opens the menu', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Right erase', 'empty');
    sfm.createRoom(2, 2, 12, 8);
    sfm.setView({ zoom: 32, x: 20, y: 20 });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const toggle = page.getByTestId('right-erase');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  // Off: a right-click opens the menu and changes nothing.
  const p = await cellPoint(page, 5, 5);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await expect(page.locator('.context-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.context-menu')).toHaveCount(0);
  expect((await cell(page, 5, 5))?.kind).toBe('floor');

  // On: hold the right button and drag along a row.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const before = await page.evaluate(() => window.sfm.history().undo.length);
  const a = await cellPoint(page, 4, 5);
  const b = await cellPoint(page, 9, 5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up({ button: 'right' });
  await expect(page.locator('.context-menu')).toHaveCount(0);
  for (let x = 4; x <= 9; x++) expect((await cell(page, x, 5))?.kind, `cell ${x},5`).toBe('empty');
  expect((await cell(page, 5, 4))?.kind).toBe('floor'); // the row above is untouched
  const hist = await page.evaluate(() => window.sfm.history().undo);
  expect(hist.length).toBe(before + 1); // the whole drag is one undo step
  expect(hist.at(-1)).toBe('Erase');

  // Shift + right-click still opens the menu, and erases nothing.
  const q = await cellPoint(page, 6, 3);
  await page.keyboard.down('Shift');
  await page.mouse.click(q.x, q.y, { button: 'right' });
  await page.keyboard.up('Shift');
  await expect(page.locator('.context-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  expect((await cell(page, 6, 3))?.kind).toBe('floor');

  // Undo brings the row back; the switch is remembered after a reload.
  await page.evaluate(() => window.sfm.undo());
  expect((await cell(page, 6, 5))?.kind).toBe('floor');
  expect(await page.evaluate(() => window.sfm.save())).toBe(true); // saved, so no recovery question after the reload
  await page.reload();
  await expect(page.getByTestId('right-erase')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('right-erase').click();
  await expect(page.getByTestId('right-erase')).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});
