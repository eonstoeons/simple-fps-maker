/**
 * Critic 7 (story) probe: an old project (no "Friendly" anywhere) plays the same before and after STY-48.
 * The app at f0b6f5e (before the Friendly switch, extracted read-only from git) opened from the file, and this build,
 * each opens the acceptance backup signal-below-08-m03-story.sfm with Open → Import; on each map and on Easy and
 * Medium, the enemies the game made (and whether each counts) are written down for comparison.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const DIR = resolve('.agents/critic7-story');
const SFM = resolve('.agents/acceptance/signal-below-08-m03-story.sfm');

async function importIt(page: Page, url: string): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto(url, { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
  if (await page.getByTestId('editor').isVisible()) await page.getByRole('button', { name: 'Open', exact: true }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import-project').click()]);
  await chooser.setFiles(SFM);
  const ask = page.getByTestId('confirm-dialog');
  await expect(page.getByTestId('editor').or(ask).first()).toBeVisible({ timeout: 60_000 });
  if (await ask.isVisible().catch(() => false)) await ask.getByRole('button', { name: /replace/i }).click();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
}

async function census(page: Page): Promise<Record<string, string[]>> {
  const levels = await page.evaluate(() => window.sfm.getProject()!.levels.map((l) => l.id));
  const out: Record<string, string[]> = {};
  for (const id of levels) {
    await page.evaluate((l) => window.sfm.switchMap(l), id);
    expect(await page.evaluate(() => window.sfm.play.start(30_000))).toBe(true);
    for (const d of ['medium', 'easy', 'hard'] as const) {
      expect(await page.evaluate((dd) => window.sfm.play.setDifficulty(dd, 30_000), d)).toBe(true);
      const list = await page.evaluate(() =>
        window.sfm.play
          .state()!
          .enemies.map((e) => `${e.id}:${e.type}:${e.counts}`)
          .sort(),
      );
      out[`${id}/${d}`] = list;
    }
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible({ timeout: 15_000 });
  }
  return out;
}

test('probe: old app (f0b6f5e) census', async ({ page }) => {
  test.setTimeout(400_000);
  await importIt(page, pathToFileURL(resolve(DIR, 'old/sfm-f0b6f5e.html')).href);
  writeFileSync(resolve(DIR, 'census-old.json'), JSON.stringify(await census(page), null, 1));
});

test('probe: this build census', async ({ page }) => {
  test.setTimeout(400_000);
  await importIt(page, '/');
  writeFileSync(resolve(DIR, 'census-new.json'), JSON.stringify(await census(page), null, 1));
});
