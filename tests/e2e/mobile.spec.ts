import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { cellPoint, collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/mobile-shots';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

type Pt = { x: number; y: number };

/** Real touch events through Chrome, so the map sees pointerType "touch". */
function fingers(cdp: CDPSession) {
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: Pt[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) });
  return {
    async drag(from: Pt, to: Pt, steps = 8) {
      await send('touchStart', [from]);
      for (let i = 1; i <= steps; i++) await send('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]);
      await send('touchEnd', []);
    },
    async pinch(center: Pt, from: number, to: number, steps = 8) {
      const at = (d: number) => [
        { x: center.x - d / 2, y: center.y },
        { x: center.x + d / 2, y: center.y },
      ];
      await send('touchStart', at(from));
      for (let i = 1; i <= steps; i++) await send('touchMove', at(from + ((to - from) * i) / steps));
      await send('touchEnd', []);
    },
    async hold(p: Pt, ms: number) {
      await send('touchStart', [p]);
      await new Promise((r) => setTimeout(r, ms));
      await send('touchEnd', []);
    },
  };
}

async function newProject(page: Page, template: string) {
  await page.goto('/');
  await page.getByTestId('new-project').tap();
  await page.getByTestId('project-name-input').fill('Phone build');
  await page.getByTestId(`template-${template}`).tap();
  await page.getByTestId('create-project').tap();
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('the editor works on a phone: panels slide over the map, touch drawing, pinch, hold for menu', async ({ page }) => {
  const errors = collectErrors(page);
  await newProject(page, 'courtyard-house');
  await expect(page.getByTestId('editor')).toHaveClass(/compact/);
  // The drawn part of the map is fitted into the phone's map area.
  const fit = await page.evaluate(() => {
    const v = window.sfm.getView();
    const c = document.querySelector('[data-testid=map-canvas]')!.getBoundingClientRect();
    return { left: v.x + 6 * v.zoom, right: v.x + 41 * v.zoom, width: c.width };
  });
  expect(fit.left).toBeGreaterThanOrEqual(0);
  expect(fit.right).toBeLessThanOrEqual(fit.width);
  await page.screenshot({ path: `${SHOTS}/01-editor.png` });

  // Nothing sticks out past the screen edge, and the map gets most of the width.
  const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth }));
  expect(widths.doc).toBeLessThanOrEqual(widths.win);
  const map = (await page.getByTestId('map-canvas').boundingBox())!;
  expect(map.width).toBeGreaterThan(280);
  await expect(page.getByTestId('play-button')).toBeInViewport();

  // The library slides over the map; picking a texture closes it again.
  await page.getByTestId('tab-walls').tap();
  await expect(page.locator('.side-panel')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/02-library.png` });
  await page.locator('.side-panel .tex-card').nth(2).tap();
  await expect(page.locator('.side-panel')).toBeHidden();

  // Draw a room with one finger on an empty part of Floor 2.
  // On a phone the floors fold into one chip in the map's corner; it opens a menu of floors.
  await page.getByTestId('floor-chip').tap();
  await page.getByRole('menuitem', { name: /Floor 2/ }).tap();
  await expect(page.getByTestId('floor-chip')).toContainText('2');
  await page.locator('[data-tool="room"]').tap();
  // Keep the drawing clear of the floor chip in the map's top-left corner.
  await page.evaluate(() => window.sfm.setView({ zoom: 12, x: 40, y: 150 }));
  const cdp = await page.context().newCDPSession(page);
  const touch = fingers(cdp);
  const before = await page.evaluate(() => window.sfm.getLevel()!.floors[1].cells.filter((c) => c.kind !== 'empty').length);
  await touch.drag(await cellPoint(page, 2, 2), await cellPoint(page, 7, 6));
  const after = await page.evaluate(() => window.sfm.getLevel()!.floors[1].cells.filter((c) => c.kind !== 'empty').length);
  expect(after - before).toBe(6 * 5);

  // Two fingers zoom without painting anything.
  const steps = (await page.evaluate(() => window.sfm.history())).undo.length;
  const zoom0 = (await page.evaluate(() => window.sfm.getView())).zoom;
  const centre = { x: map.x + map.width / 2, y: map.y + map.height / 2 };
  await touch.pinch(centre, 80, 200);
  const zoom1 = (await page.evaluate(() => window.sfm.getView())).zoom;
  expect(zoom1).toBeGreaterThan(zoom0 * 1.8);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[1].cells.filter((c) => c.kind !== 'empty').length)).toBe(after);
  expect((await page.evaluate(() => window.sfm.history())).undo.length).toBe(steps);

  // Hold a finger down for the menu (the right-click menu on a computer).
  await touch.hold(centre, 750);
  await expect(page.locator('.context-menu')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/03-hold-menu.png` });
  await page.keyboard.press('Escape');
  await expect(page.locator('.context-menu')).toBeHidden();

  // Properties come up as a sheet. With a cell selected they show the cell; "Map settings"
  // goes back to the map's own settings (there is no Esc key on a phone).
  await page.locator('[data-tool="select"]').tap();
  await page.evaluate(() => window.sfm.setView({ zoom: 12, x: 40, y: 150 }));
  const cellAt = await cellPoint(page, 4, 4);
  await page.touchscreen.tap(cellAt.x, cellAt.y);
  await page.getByTestId('props-open').tap();
  await expect(page.getByTestId('properties')).toBeVisible();
  await expect(page.getByTestId('properties').locator('.panel-head h2')).toHaveText('Cell');
  await page.getByTestId('props-map').tap();
  await expect(page.getByTestId('properties').locator('.panel-head h2')).toHaveText('Map');
  await page.getByTestId('properties').getByText('Rain', { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/04-properties.png` });
  const rainBefore = await page.evaluate(() => window.sfm.getLevel()!.environment.rain);
  await page.locator('label.toggle', { has: page.getByTestId('prop-rain') }).tap();
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.rain)).toBe(!rainBefore);
  await page.getByTestId('props-close').tap();
  await expect(page.getByTestId('properties')).toBeHidden();

  // Problems tab opens the bottom panel.
  await page.getByTestId('bottom-tab-problems').tap();
  await page.screenshot({ path: `${SHOTS}/05-problems.png` });
  expect(errors).toEqual([]);
});

test('the home screen and new project dialog fit a phone', async ({ page }) => {
  await page.goto('/');
  await page.screenshot({ path: `${SHOTS}/00-home.png` });
  await page.getByTestId('new-project').tap();
  await expect(page.getByTestId('create-project')).toBeVisible();
  await page.waitForTimeout(400); // let the dialog finish fading in
  await page.screenshot({ path: `${SHOTS}/00-new-project.png` });
  const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth }));
  expect(widths.doc).toBeLessThanOrEqual(widths.win);
});
