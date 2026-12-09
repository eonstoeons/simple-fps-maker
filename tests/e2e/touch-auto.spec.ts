/**
 * Touch controls in "auto" mode: shown at once on a phone (editor Playtest and an exported game opened from a file),
 * not on a desktop, and on a desktop with a touch screen only once the screen is touched.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const OUT = join(process.cwd(), '.agents', 'hands', 'pw-files');
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;
/** A finger on a computer with a mouse (a touch laptop): the first touch event the page sees. */
const touch = () => window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
const touchUi = (p: Page) => p.getByTestId('touch-controls');

async function build(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Touch Auto', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function playtest(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
}

test('Playtest: a phone gets the touch controls at once, a desktop none, a mouse desktop after a touch', async ({ browser }) => {
  const phone = await browser.newContext(PHONE);
  const p = await phone.newPage();
  await build(p);
  await playtest(p);
  await expect(touchUi(p)).toBeVisible();
  await phone.close();

  const desk = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const d = await desk.newPage();
  await build(d);
  await playtest(d);
  await d.waitForTimeout(500);
  await expect(touchUi(d)).toHaveCount(0);
  await desk.close();

  const lap = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const l = await lap.newPage();
  await build(l);
  await playtest(l);
  await l.waitForTimeout(500);
  await expect(touchUi(l)).toHaveCount(0);
  await l.evaluate(touch);
  await expect(touchUi(l)).toBeVisible();
  await lap.close();
});

async function openExport(browser: Browser, file: string, opts: object) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(file).href);
  await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('title-new').click();
  await expect(page.getByTestId('play-view')).toBeVisible({ timeout: 60_000 });
  return { page, close: () => ctx.close() };
}

test('Exported game opened from a file: phone shows the controls, desktop does not, mouse desktop after a touch', async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  await build(page);
  const out = await page.evaluate(() => window.sfm.exportGame({}));
  expect(out).toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'touch-auto.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  await ctx.close();

  const ph = await openExport(browser, file, PHONE);
  await expect(touchUi(ph.page)).toBeVisible();
  await ph.close();

  const dk = await openExport(browser, file, { viewport: { width: 1280, height: 720 } });
  await dk.page.waitForTimeout(500);
  await expect(touchUi(dk.page)).toHaveCount(0);
  await dk.close();

  const lp = await openExport(browser, file, { viewport: { width: 1280, height: 720 } });
  await lp.page.waitForTimeout(500);
  await expect(touchUi(lp.page)).toHaveCount(0);
  await lp.page.evaluate(touch);
  await expect(touchUi(lp.page)).toBeVisible();
  await lp.close();
});
