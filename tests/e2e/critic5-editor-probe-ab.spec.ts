/**
 * Critic 5 (editor): blind A/B of the stairs preview. The same layout in the app from before the change
 * (f0b6f5e, standalone file) and in this build; which one is A was set by a coin written to
 * .agents/critic5-editor/ab/coin.txt before any picture was taken. Pictures: ab/A-*.png and ab/B-*.png.
 */
import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cellPoint, newProject } from './helpers';

const ROOT = resolve('..');
const AB = resolve(ROOT, 'ab');
const OLD = resolve(ROOT, 'old', 'app-f0b6f5e.html');

async function drag(page: Page, key: string | null, from: [number, number], to: [number, number], shot?: string) {
  if (key) await page.keyboard.press(key);
  const was = shot ? await snap(page) : '';
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.waitForTimeout(120);
  if (shot) await page.getByTestId('map-canvas').screenshot({ path: shot });
  await page.mouse.up();
  // each preview on the same map: what a shot drag built is undone
  if (shot && (await snap(page)) !== was) await page.keyboard.press('Control+z');
}
const snap = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors[0].cells));

async function room(page: Page, from: [number, number], to: [number, number], floorHeight: number) {
  await page.keyboard.press('r');
  const box = page.getByTestId('opt-room-floor').locator('input');
  await box.fill(String(floorHeight));
  await box.press('Enter');
  await drag(page, 'r', from, to);
}

for (const side of ['A', 'B'] as const) {
  test(`AB ${side}`, async ({ page }) => {
    test.setTimeout(240_000);
    const coin = readFileSync(resolve(AB, 'coin.txt'), 'utf8').match(/coin=(heads|tails)/)![1];
    const before = (side === 'A') === (coin === 'heads');
    if (before) {
      test.skip(!existsSync(OLD), 'old app missing');
      await page.goto(pathToFileURL(OLD).href, { timeout: 180_000 });
    } else await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible({ timeout: 120_000 });
    await newProject(page, 'Stairs preview', 'empty');
    await page.evaluate(() => window.sfm.setView({ zoom: 20, x: 20, y: 20 }));
    await room(page, [2, 2], [12, 12], 0);
    await room(page, [24, 2], [34, 12], 4);
    await drag(page, 'h', [10, 7], [26, 7]);
    await drag(page, 's', [13, 7], [25, 7], resolve(AB, `${side}-1-uphill.png`));
    await drag(page, 's', [25, 7], [13, 7], resolve(AB, `${side}-2-downhill.png`));
    await drag(page, 's', [25, 7], [22, 7], resolve(AB, `${side}-3-downhill-short.png`));
  });
}
