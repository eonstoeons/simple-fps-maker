/**
 * MOVE (owner, 2026-12-09: "when you import a map trying to move them up or down doesnt work"): Move up and Move down
 * in a map's right-click menu move it past the map shown next to it in its own section of the Maps panel. A map added
 * last (as an import adds them) stood in the project's whole list next to maps of other sections, so it swapped places
 * with a map the section does not show and nothing seemed to move. The start map stays first in the play-order list.
 */
import { expect, test, type Page } from '@playwright/test';
import { openTab } from './helpers';

async function menu(page: Page, name: string, item: string): Promise<boolean> {
  await page.getByTestId('map-row').filter({ hasText: name }).first().click({ button: 'right' });
  const it = page.getByRole('menuitem', { name: item, exact: true });
  await expect(it).toBeVisible();
  const off = await it.isDisabled();
  if (!off) await it.click();
  else await page.keyboard.press('Escape');
  return !off;
}

test('Move up and down follow the section a map is shown in; a map added last moves', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('Move maps', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  // Map 1 (the start, campaign), then a horde map, then two campaign maps: "Imported" last, after a horde map, as an
  // import leaves it.
  await page.evaluate(() => {
    const s = window.sfm;
    s.newMap({ type: 'campaign', name: 'Second' });
    s.newMap({ type: 'horde', name: 'Hold out' });
    s.newMap({ type: 'campaign', name: 'Imported' });
  });
  await openTab(page, 'maps');
  await expect(page.getByTestId('map-row').filter({ hasText: 'Imported' })).toBeVisible();
  // (The Campaign section's rows in order: every row but the horde map's.)
  const campaign = async () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="map-row"] .map-name')]
        .map((e) => e.textContent ?? '')
        .filter((n) => n !== 'Hold out'),
    );
  expect(await campaign()).toEqual(['Map 1', 'Second', 'Imported']);

  // Move up: past "Second" (not past the horde map next to it in the project's list).
  expect(await menu(page, 'Imported', 'Move up')).toBe(true);
  await expect.poll(campaign).toEqual(['Map 1', 'Imported', 'Second']);
  // The start map stays first: the map after it cannot move up, and the start map cannot move down.
  expect(await menu(page, 'Imported', 'Move up')).toBe(false);
  expect(await menu(page, 'Map 1', 'Move down')).toBe(false);
  // Move down: back past "Second"; the last cannot move down.
  expect(await menu(page, 'Imported', 'Move down')).toBe(true);
  await expect.poll(campaign).toEqual(['Map 1', 'Second', 'Imported']);
  expect(await menu(page, 'Imported', 'Move down')).toBe(false);
  // Undo puts it back as one step.
  await menu(page, 'Imported', 'Move up');
  await expect.poll(campaign).toEqual(['Map 1', 'Imported', 'Second']);
  await page.keyboard.press('Control+z');
  await expect.poll(campaign).toEqual(['Map 1', 'Second', 'Imported']);
  // The horde map, alone in its section, has nowhere to move.
  expect(await menu(page, 'Hold out', 'Move up')).toBe(false);
  expect(await menu(page, 'Hold out', 'Move down')).toBe(false);
});
