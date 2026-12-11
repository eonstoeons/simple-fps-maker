/**
 * GEN-13: with touch controls off, the keyboard help line at the bottom must not cover the health or the weapon and
 * ammo boxes, in any HUD style and any window size. (It sat between them with a width of "the window less 480 px": a
 * negative width on a phone, a one-word column over the ammo box, and on a tablet it still reached the weapon box.)
 */
import { expect, test, type Page } from '@playwright/test';

const STYLES = ['standard', 'boomer', 'pixel', 'military', 'minimal', 'scifi', 'horror', 'fantasy'] as const;

async function playAt(page: Page, width: number, height: number, style: string): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (style) => {
    const sfm = window.sfm;
    await sfm.newProject('Narrow HUD', 'empty');
    sfm.createRoom(2, 2, 14, 12);
    sfm.placePlayerStart(4, 8, 0);
    sfm.setHud({ style } as never);
  }, style);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect(page.getByTestId('play-hint')).toBeVisible();
}

type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

for (const [w, h] of [
  [390, 844],
  [360, 640],
  [768, 1024],
  [1024, 768],
  [1280, 720],
] as const)
  test(`${w}×${h}, touch controls off: the keyboard help covers neither the health nor the weapon and ammo boxes, and those never cover each other, in every HUD style`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const bad: string[] = [];
    for (const style of STYLES) {
      await playAt(page, w, h, style);
      expect(await page.evaluate(() => [...document.querySelector('[data-testid=play-view]')!.classList].join(' '))).toContain(`hud-${style}`);
      const hint = (await page.getByTestId('play-hint').boundingBox())!;
      const boxes = await page.evaluate(() =>
        ['.play-weapon-box', '.play-status']
          .map((s) => [s, document.querySelector(s)?.getBoundingClientRect()] as const)
          .filter((e): e is readonly [string, DOMRect] => !!e[1] && e[1].width > 0)
          .map(([s, r]) => ({ s, x: r.x, y: r.y, width: r.width, height: r.height })),
      );
      if (boxes.length !== 2) bad.push(`${style}: found ${boxes.map((b) => b.s)}`);
      for (const b of boxes) if (overlap(hint, b) > 0) bad.push(`${style}: the help covers ${b.s} ${JSON.stringify({ hint, b })}`);
      // Wholly on the screen, and a readable line, not a column of single words.
      if (hint.x < 0 || hint.x + hint.width > w || hint.y < 0 || hint.y + hint.height > h) bad.push(`${style}: off the screen ${JSON.stringify(hint)}`);
      if (hint.width < 200) bad.push(`${style}: squeezed to ${Math.round(hint.width)} px wide`);
      // GEN-20: the weapon and ammo box and the health and armour boxes never cover each other, and both are wholly on the screen.
      if (boxes.length === 2 && overlap(boxes[0], boxes[1]) > 0) bad.push(`${style}: the weapon box covers the health boxes ${JSON.stringify(boxes)}`);
      for (const b of boxes) if (b.x < 0 || b.x + b.width > w + 0.5 || b.y < 0 || b.y + b.height > h + 0.5) bad.push(`${style}: ${b.s} off the screen ${JSON.stringify(b)}`);
    }
    expect(bad).toEqual([]);
  });
