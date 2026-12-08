/**
 * ORIG: the originality check in the Generate campaign window, as wired by CAMP. A planned campaign shows the
 * check's summary in plain words (never "cleared"). Built, it is remembered in the project; planning the same
 * choices and seed again gives the same campaign back (a plan is never compared with its own build; other campaigns
 * in the project still steer it). The exported game's credits say the campaign was made by the generator, and from
 * which seed.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { collectErrors, openTab } from './helpers';
import { openGame } from './qa-save-helpers';

test.use({ actionTimeout: 30_000 });

async function planOne(page: Page, seed: string): Promise<string> {
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();
  const len = page.getByTestId('cg-length').locator('input');
  await len.fill('1');
  await len.press('Enter');
  await page.getByTestId('cg-seed').fill(seed);
  await page.getByTestId('cg-plan').click();
  await expect(page.getByTestId('cg-outline')).toBeVisible({ timeout: 60_000 });
  const summary = page.getByTestId('originality-summary');
  await expect(summary).toBeVisible();
  await expect(page.getByTestId('originality-summary-text')).toHaveText(/^Originality check: /);
  await expect(summary).toContainText('not a legal clearance');
  await expect(summary).not.toContainText(/copyright|cleared for/i);
  // "Make a different one" is there exactly when something is left to look at.
  const flagged = (await summary.getAttribute('class'))?.includes('flagged');
  await expect(page.getByTestId('originality-redo')).toHaveCount(flagged ? 1 : 0);
  return (await page.getByTestId('cg-title').innerText()).trim();
}

test('Generate campaign: originality summary, the project remembers built campaigns, and the game credits the generator', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('ORIG summary', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');

  const first = await planOne(page, 'ORIGSUM1');
  await page.getByTestId('cg-build').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toHaveCount(0, { timeout: 180_000 });
  const kept = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    return { memory: p.originality?.campaigns ?? [], campaignId: p.campaignPlans?.[0]?.campaignId ?? '' };
  });
  expect(kept.memory).toHaveLength(1);
  expect(kept.memory[0]).toMatchObject({ seed: 'ORIGSUM1', campaignId: kept.campaignId });

  // The same choices and seed again: the same campaign (the plan is not compared with its own build).
  const second = await planOne(page, 'ORIGSUM1');
  expect(second).toBe(first);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('campaign-gen-dialog')).toHaveCount(0);

  // The exported game, opened offline: Options → Credits names the campaign and its seed.
  const out = await page.evaluate(() => window.sfm.exportGame());
  expect(out).toBeTruthy();
  mkdirSync(info.outputDir, { recursive: true });
  const path = info.outputPath('generated-game.html');
  writeFileSync(path, Buffer.from(out!.base64, 'base64'));
  const { game, errors: gameErrors, requests, close } = await openGame(browser, path);
  await game.getByTestId('title-options').click();
  const credits = game.getByTestId('game-credits');
  await expect(credits).toBeVisible();
  await expect(credits).toContainText(`Campaign "`);
  await expect(credits).toContainText(`made by the Simple FPS Maker - Retro generator from seed "ORIGSUM1"`);
  await credits.scrollIntoViewIfNeeded();
  await game.screenshot({ path: info.outputPath('generated-credits.png') });
  expect(gameErrors).toEqual([]);
  expect(requests).toEqual([]);
  await close();
  expect(errors).toEqual([]);
});
