/**
 * DENS (S9), through the real UI: the Enemy density choice in the map generator (Normal by default; Heavy makes more
 * enemies and Sparse fewer for the same code; not offered for a versus map without monsters; the kept Heavy map keeps
 * its enemies after a save and reload), in the campaign generator (Normal by default) and in Game settings > Endless
 * (kept after a save and reload; Normal is not written).
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const seg = (page: Page, id: string, label: string | RegExp) => page.getByTestId(id).locator('button[role="radio"]', { hasText: label });
const foes = (page: Page) =>
  page.evaluate(
    () =>
      window.sfm
        .getLevel()!
        .floors.flatMap((f) => f.things)
        .filter((t) => t.type.startsWith('enemy_')).length,
  );

async function generate(page: Page): Promise<number> {
  await page.getByTestId('gen-generate').click();
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  await expect(page.getByTestId('gen-result-code')).toHaveText('DENU-0001');
  const text = (await page.getByTestId('gen-summary').textContent()) ?? '';
  const m = /(\d+) enemies/.exec(text);
  expect(m, text).not.toBeNull();
  return Number(m![1]);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
});

test('the map generator: Normal by default, Heavy more and Sparse fewer for one code; the kept map survives a reload', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.evaluate(async () => window.sfm.newProject('Density generator', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await seg(page, 'gen-mode', 'Campaign').click();
  await seg(page, 'gen-size', 'Medium').click();
  // The map code is under More options (collapsed by default since b6d69cd): open it the way a person does (DQA-38).
  const more = page.getByTestId('gen-more');
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
  const code = page.getByTestId('gen-code');
  await expect(code).toBeVisible();
  await code.fill('DENU-0001');
  await code.press('Tab');
  await expect(code).toHaveValue('DENU-0001');
  await expect(seg(page, 'gen-enemy-density', 'Normal')).toHaveAttribute('aria-checked', 'true');
  const normal = await generate(page);
  await seg(page, 'gen-enemy-density', 'Sparse').click();
  const sparse = await generate(page);
  await seg(page, 'gen-enemy-density', 'Heavy').click();
  await expect(seg(page, 'gen-enemy-density', 'Heavy')).toHaveAttribute('aria-checked', 'true');
  const heavy = await generate(page);
  console.log('enemies by density (DENU-0001, campaign, medium):', JSON.stringify({ sparse, normal, heavy }));
  expect(sparse).toBeLessThan(normal);
  expect(heavy).toBeGreaterThan(normal);
  // A deathmatch without monsters has no enemies to set.
  await seg(page, 'gen-mode', /^Deathmatch$/).click();
  await expect(page.getByTestId('gen-enemy-density')).toHaveCount(0);
  await seg(page, 'gen-mode', 'Campaign').click();
  await expect(seg(page, 'gen-enemy-density', 'Heavy')).toHaveAttribute('aria-checked', 'true');
  const again = await generate(page);
  expect(again).toBe(heavy);
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toHaveCount(0);
  const kept = await foes(page);
  expect(kept, 'the kept map has its enemies').toBeGreaterThan(normal);
  // DNS-5: the kept map is added beside Map 1, and a reopened project shows Map 1 first: count the kept map's own enemies.
  const keptId = await page.evaluate(() => window.sfm.getLevel()!.id);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  const after = await page.evaluate(
    (id) =>
      window.sfm
        .getProject()!
        .levels.find((l) => l.id === id)
        ?.floors.flatMap((f) => f.things)
        .filter((t) => t.type.startsWith('enemy_')).length ?? -1,
    keptId,
  );
  expect(after, 'the kept map is still there with every enemy').toBe(kept);
  expect(errors).toEqual([]);
});

test('the campaign generator offers it, Normal by default; Endless keeps its density through a reload', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.evaluate(async () => window.sfm.newProject('Density campaign', 'starter-room'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();
  await expect(seg(page, 'cg-enemy-density', 'Normal')).toHaveAttribute('aria-checked', 'true');
  await seg(page, 'cg-enemy-density', 'Increased').click();
  await expect(seg(page, 'cg-enemy-density', 'Increased')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('campaign-gen-dialog')).toHaveCount(0);

  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Endless').click();
  await page.getByTestId('gs-endless-on').check({ force: true });
  await expect(seg(page, 'gs-endless-enemy-density', 'Normal')).toHaveAttribute('aria-checked', 'true');
  await seg(page, 'gs-endless-enemy-density', 'Heavy').click();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.sfm.gameSettings().endless?.enemyDensity)).toBe('heavy');
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => window.sfm.gameSettings().endless?.enemyDensity)).toBe('heavy');
  // Back to Normal: nothing is written (an old project reads the same).
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Endless').click();
  await seg(page, 'gs-endless-enemy-density', 'Normal').click();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => 'enemyDensity' in (window.sfm.gameSettings().endless ?? {}))).toBe(false);
  expect(errors).toEqual([]);
});
