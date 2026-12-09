/**
 * FRESH (owner, 2026-12-09: "when generating a map with the same settings it just reproduces the same map … it should
 * never be the same map twice … it needs to be the default"): the Generate window's Generate makes a new map with a new
 * code each time, as Regenerate does; a code typed into Map code is kept (that map again) until cleared or Regenerate.
 * The campaign window's Plan makes a new campaign with a new seed each time; a typed seed is kept.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

async function idle(page: Page): Promise<void> {
  await expect(page.getByTestId('gen-generate')).toHaveText(/^\s*Generate\s*$/, { timeout: 90_000 });
  await expect(page.getByTestId('gen-summary')).toBeVisible();
}
const shown = async (page: Page) => ({
  code: (await page.getByTestId('gen-result-code').textContent())!.trim(),
  map: await page.getByTestId('gen-top').getAttribute('src'),
});

test('Generate makes a new map each time with the same choices; a typed code makes its map again', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('Fresh maps', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('generate-dialog')).toBeVisible();
  await page.getByTestId('gen-size').getByText('Small').click();
  await idle(page);
  const seen = [await shown(page)];
  for (let i = 0; i < 3; i++) {
    await page.getByTestId('gen-generate').click();
    await idle(page);
    await expect.poll(async () => (await shown(page)).code).not.toBe(seen.at(-1)!.code);
    seen.push(await shown(page));
  }
  expect(new Set(seen.map((s) => s.code)).size, 'four codes').toBe(4);
  expect(new Set(seen.map((s) => s.map)).size, 'four different maps').toBe(4);

  // A typed code: Generate makes that map, again and again.
  const t = page.getByTestId('gen-more');
  if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
  await page.getByTestId('gen-code').fill('K7QM-29XA');
  await page.getByTestId('gen-code').press('Tab');
  await page.getByTestId('gen-generate').click();
  await idle(page);
  await expect(page.getByTestId('gen-result-code')).toHaveText('K7QM-29XA');
  const pinned = await shown(page);
  await page.getByTestId('gen-generate').click();
  await idle(page);
  expect(await shown(page)).toEqual(pinned);
  // Regenerate lets go of it: new maps again.
  await page.getByTestId('gen-regenerate').click();
  await idle(page);
  await expect(page.getByTestId('gen-result-code')).not.toHaveText('K7QM-29XA');
  const after = (await shown(page)).code;
  await page.getByTestId('gen-generate').click();
  await idle(page);
  await expect(page.getByTestId('gen-result-code')).not.toHaveText(after);
  expect(errors).toEqual([]);
});

test('Plan makes a new campaign each time; a typed seed makes it again', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('Fresh campaigns', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();
  const len = page.getByTestId('cg-length').locator('input');
  await len.fill('2');
  await len.press('Enter');
  const plan = async () => {
    await page.getByTestId('cg-plan').click();
    await expect(page.getByTestId('cg-outline')).toBeVisible({ timeout: 60_000 });
    const out = { title: (await page.getByTestId('cg-title').textContent())!.trim(), m0: await page.getByTestId('cg-mission-0').innerText() };
    await page.getByTestId('cg-back').click();
    await expect(page.getByTestId('cg-choices')).toBeVisible();
    return { ...out, seed: await page.getByTestId('cg-seed').inputValue() };
  };
  const a = await plan();
  const b = await plan();
  expect(b.seed).not.toBe(a.seed);
  expect(`${b.title}|${b.m0}`).not.toBe(`${a.title}|${a.m0}`);
  // A typed seed: the same campaign twice.
  await page.getByTestId('cg-seed').fill('MYCAMPAIGN');
  const c = await plan();
  const d = await plan();
  expect([c.seed, d.seed]).toEqual(['MYCAMPAIGN', 'MYCAMPAIGN']);
  expect(`${d.title}|${d.m0}`).toBe(`${c.title}|${c.m0}`);
  expect(errors).toEqual([]);
});

test('a kept generated map never changes by itself: switching away and back, more generating, a reload', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('Kept maps', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await page.getByTestId('gen-size').getByText('Small').click();
  await idle(page);
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toHaveCount(0);
  const shape = () =>
    page.evaluate(() => {
      const l = window.sfm.getLevel()!;
      return { id: l.id, json: JSON.stringify(l.floors.map((f) => [f.cells, f.things.map((t) => [t.type, t.x, t.y])])) };
    });
  const kept = await shape();
  // More maps generated (each a new one), then back to the kept one: the same as it was.
  await page.getByTestId('generate-map').click();
  await idle(page);
  await page.getByTestId('gen-keep').click();
  await expect(page.getByTestId('generate-dialog')).toHaveCount(0);
  expect((await shape()).json, 'the second map is another map').not.toBe(kept.json);
  await page.evaluate((id) => window.sfm.switchMap(id), kept.id);
  expect(await shape()).toEqual(kept);
  // Saved and opened again: still the same.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  await page.evaluate((id) => window.sfm.switchMap(id), kept.id);
  expect(await shape()).toEqual(kept);
  expect(errors).toEqual([]);
});
