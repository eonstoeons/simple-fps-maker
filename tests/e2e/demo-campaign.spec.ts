/**
 * DEMO (owner, 2026-12-11): the promotional package's demo campaign ("The Long Way Round", a 5-map zombie outbreak
 * in 3 episodes) is built into the app. One click on the home screen opens it as a project, whole, and it plays.
 */
import { expect, test } from '@playwright/test';
import { collectErrors } from './helpers';

test('the home screen opens the built-in demo campaign, and it plays', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('quick-demo').click();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  const p = await page.evaluate(() => {
    const pr = window.sfm.getProject()!;
    return { name: pr.name, maps: pr.levels.length, campaigns: pr.campaigns.map((c) => c.id), episodes: pr.episodes.length };
  });
  expect(p.name).toBe('Dead District');
  expect(p.maps).toBe(5);
  expect(p.episodes).toBe(3);
  expect(p.campaigns.length).toBeGreaterThanOrEqual(1);
  expect(await page.evaluate((c) => window.sfm.play.startGame(`campaign:${c}`), p.campaigns[0])).toBe(true);
  await page.getByTestId('title-new').click();
  // Through the opening cards and story to the first map.
  for (let i = 0; i < 12; i++) {
    if ((await page.evaluate(() => window.sfm.play.state()?.frames ?? 0)) > 2) break;
    for (const id of ['story-next', 'episode-card-go', 'cutscene-skip', 'story-skip'])
      if (await page.getByTestId(id).isVisible().catch(() => false)) await page.getByTestId(id).click().catch(() => {});
    await page.waitForTimeout(300);
  }
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  expect(errors).toEqual([]);
});

// DEMO-1 (found by scenarios H, 2026-12-11): the demo button's long name spilled over the Sci-fi button above it, so a
// click on Sci-fi opened the demo campaign. Each quick-start button now takes its own clicks.
test('each quick-start button takes its own clicks: Sci-fi makes a Sci-fi game, not the demo', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.locator('.home-quick button').evaluateAll((b) => b.map((x) => x.getAttribute('data-testid')!));
  expect(ids).toContain('quick-demo');
  for (const id of ids) {
    const hit = await page.evaluate((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`)!;
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }, id);
    expect(hit, `${id} is under its own middle`).toBe(true);
  }
  await page.getByTestId('quick-scifi').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()!.name)).toBe('Sci-fi game');
});
