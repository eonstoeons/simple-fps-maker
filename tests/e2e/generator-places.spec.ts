/**
 * LVL: campaign maps are maps of a place. In the real Generate screen: a map preset makes a map at once, the Place and
 * Outline choices are there, the kept map is named after its place, it shows in the 2D and 3D views, and place maps
 * pass the checks and start in Playtest (generator.spec.ts walks campaign maps from start to exit).
 */
import { expect, test } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/generator-shots';

test('map presets, place and outline in the Generate screen; 2D and 3D views', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('Places', 'empty'));
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  await expect(page.getByTestId('gen-summary')).toBeVisible({ timeout: 15000 });
  await page.getByTestId('gen-theme-zombie').click();
  // A preset makes the map at once.
  await page.getByTestId('gen-cpreset-tight').click();
  await expect(page.getByTestId('gen-summary')).toContainText(/Small/, { timeout: 15000 });
  await page.getByTestId('gen-cpreset-classic').click();
  await expect(page.getByTestId('gen-summary')).toContainText(/Medium .*\(zombie/i, { timeout: 15000 });
  // Place and Outline are real choices (More options).
  if (!(await page.getByTestId('gen-place').count())) await page.getByTestId('gen-more').click();
  await expect(page.getByTestId('gen-place')).toBeAttached();
  await expect(page.getByTestId('gen-form')).toBeAttached();
  await page.screenshot({ path: `${SHOTS}/places-generate.png` });
  await page.getByTestId('gen-keep').click();
  const kept = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    return { name: l.name, docs: window.sfm.getProject()!.story.documents.length, things: l.floors[0].things.length };
  });
  expect(kept.name).toMatch(/\S: \S/);
  expect(kept.docs).toBeGreaterThan(0);
  // 2D, then 3D.
  await page.evaluate(() => window.sfm.view.setMode('map'));
  await page.screenshot({ path: `${SHOTS}/places-2d.png` });
  await page.evaluate(() => window.sfm.view.setMode('3d'));
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/places-3d.png` });
  await page.evaluate(() => window.sfm.view.setMode('map'));
  expect(errors).toEqual([]);
});

test('generated place maps: checks pass and they start in Playtest', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('Places walk', 'empty'));
  for (const o of [
    { theme: 'zombie', place: 'hospital', code: 'PLWK-0001' },
    { theme: 'fantasy', place: 'castle', code: 'PLWK-0002' },
    { theme: 'scifi', form: 'linear', code: 'PLWK-0003' },
  ]) {
    const r = await page.evaluate((x) => window.sfm.generateMap({ mode: 'campaign', size: 'small', complexity: 3, ...x } as never), o);
    expect(r, JSON.stringify(o)).not.toBeNull();
    expect(r!.ok, JSON.stringify(o)).toBe(true);
    const probs = await page.evaluate((id) => {
      window.sfm.switchMap(id);
      return window.sfm
        .problems()
        .filter((p) => p.severity === 'error')
        .map((p) => p.message);
    }, r!.mapId);
    expect(probs, JSON.stringify(o)).toEqual([]);
    expect(await page.evaluate(() => window.sfm.play.start(20000))).toBe(true);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/places-${o.code}-play.png` });
    await page.evaluate(() => window.sfm.play.stop());
  }
  expect(errors).toEqual([]);
});
