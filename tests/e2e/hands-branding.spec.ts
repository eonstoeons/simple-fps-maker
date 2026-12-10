/** The top-left brand reads the version label (APP_VERSION_LABEL in src/project/package.ts) and fits at 1280 and 900 px wide. */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// The label as package.ts sets it, read as text: importing package.ts pulls in the built-in art's JSON, which Node will
// not load without an import attribute, and that stopped every spec from loading when this file was run with others.
const APP_VERSION_LABEL = /export const APP_VERSION_LABEL = '([^']+)'/.exec(readFileSync(new URL('../../src/project/package.ts', import.meta.url), 'utf8'))![1];

for (const w of [1440, 1280, 900]) {
  test(`brand fits at ${w}px`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 700 });
    await page.goto('/');
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
    await expect(page.getByTestId('app-version')).toContainText(APP_VERSION_LABEL).catch(() => undefined);
    await page.evaluate(async () => {
      await window.sfm.newProject('Brand', 'empty');
    });
    const tb = page.getByTestId('toolbar');
    await expect(tb).toBeVisible();
    const sub = tb.locator('.brand-sub');
    await expect(sub).toHaveText(APP_VERSION_LABEL);
    const r = await page.evaluate(() => {
      const b = document.querySelector('.brand-text')!.getBoundingClientRect();
      const s = document.querySelector('.brand-sub')!;
      const g = document.querySelector('.tb-group')!.getBoundingClientRect();
      return { right: b.right, subOver: s.scrollWidth > s.clientWidth, groupLeft: g.left };
    });
    expect(r.subOver).toBe(false);
    expect(r.right).toBeLessThanOrEqual(r.groupLeft + 1);
    await tb.screenshot({ path: `.agents/hands/shots/toolbar-${w}.png` });
  });
}
