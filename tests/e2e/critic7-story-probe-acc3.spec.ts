/** Critic 7 probe: a hidden red key shown by an event at 2 s, with F5 / F9 before and after it shows. */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, newProject, openTab } from './helpers';

const SHOTS = resolve('.agents/critic7-story/shots');
mkdirSync(SHOTS, { recursive: true });

async function place(page: Page, tab: string, kind: string, x: number, y: number) {
  await page.keyboard.press('Escape');
  await openTab(page, tab);
  await page.getByTestId(`thing-${kind}`).click();
  await clickCell(page, x, y);
  await page.keyboard.press('Escape');
}

test('probe ACC-3: F5 before the key shows, F9 after: hidden again and shown again; F5 after, take it, F9: back', async ({ page }) => {
  test.setTimeout(200_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
  if (await page.getByTestId('editor').isVisible()) await page.getByRole('button', { name: 'Open', exact: true }).click();
  await newProject(page, 'Vault2', 'starter-room');
  await place(page, 'objects', 'key_red', 24, 23);
  await page.keyboard.press('v');
  await clickCell(page, 24, 23);
  await page.getByTestId('prop-hidden').check({ force: true });
  await openTab(page, 'story');
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('time');
  await page.getByTestId('event-seconds').fill('2');
  await page.getByTestId('event-seconds').press('Enter');
  await page.getByTestId('event-add-kind').selectOption('show');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-thing').click();
  await clickCell(page, 24, 23);
  await page.getByTestId('story-event-done').click();
  await place(page, 'objects', 'exit', 29, 27);
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);

  const keyShown = () => page.evaluate(() => window.sfm.play.state()!.pickups.some((k) => k.type === 'key_red'));
  const run = (s: number) => page.evaluate((t) => window.sfm.play.simulate({}, t), s);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  await run(0.5);
  const log: Record<string, unknown> = {};
  log.at05 = await keyShown();
  await page.keyboard.press('F5');
  await expect(page.getByTestId('play-message')).toContainText('saved', { timeout: 5000 });
  await run(2.5);
  log.at3 = await keyShown();
  await page.keyboard.press('F9');
  await page.waitForTimeout(500);
  log.afterLoad = await keyShown();
  await run(2.5);
  log.afterLoadPlus = await keyShown();
  // Save with the key shown, take it, load: the key is back on the floor and not in the pocket.
  await page.keyboard.press('F5');
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    window.sfm.play.teleport(24.5, 23.5);
    window.sfm.play.simulate({}, 0.5);
  });
  log.taken = await page.evaluate(() => window.sfm.play.state()!.keys);
  await page.keyboard.press('F9');
  await page.waitForTimeout(500);
  log.afterLoad2 = { shown: await keyShown(), keys: await page.evaluate(() => window.sfm.play.state()!.keys) };
  await page.screenshot({ path: `${SHOTS}/probe-acc3-f9.png` });
  console.log('ACC3', JSON.stringify(log));
  expect(log).toMatchObject({ at05: false, at3: true, afterLoad: false, afterLoadPlus: true, taken: ['red'], afterLoad2: { shown: true, keys: [] } });
  expect(errors).toEqual([]);
});
