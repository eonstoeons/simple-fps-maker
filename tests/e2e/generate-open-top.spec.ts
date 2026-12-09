/**
 * GENTOP (owner, 2026-12-09: "when generating a map it starts you on settings and you have to scroll up it needs to
 * start at the top where the theme is"): the Generate window opens at the top, with the chosen theme in focus. Before,
 * the window focused its first box (the Complex layouts switch), and on a short screen that scrolled it to the settings.
 */
import { expect, test } from '@playwright/test';
import { openTab } from './helpers';

test.use({ viewport: { width: 1366, height: 640 } });

test('the Generate window opens at the top, on the theme, on a short screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('Generate top', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  for (const pass of [1, 2]) {
    await page.getByTestId('generate-map').click();
    await expect(page.getByTestId('generate-dialog')).toBeVisible();
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const b = document.querySelector('[data-testid="generate-dialog"] .modal-body') as HTMLElement;
      return { top: b.scrollTop, tall: b.scrollHeight > b.clientHeight + 50, active: document.activeElement?.getAttribute('data-testid') ?? '' };
    });
    expect(r.tall, 'the window is taller than the screen, so it could scroll').toBe(true);
    expect(r.top, `pass ${pass}`).toBe(0);
    expect(r.active).toMatch(/^gen-theme-/);
    await expect(page.getByTestId('gen-theme-horror')).toBeInViewport();
    // (Again with another theme chosen: it opens on that one.)
    await page.getByTestId('gen-theme-scifi').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('generate-dialog')).toHaveCount(0);
  }
});
