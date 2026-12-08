/**
 * The 3D staircase overhaul (STAIR) S4 and S5, real mouse and keys. The Stairs tool's "One step at a time": three
 * clicks on the map and the same three clicks in the 3D view make the same saved map (one staircase of three steps).
 * Then one step: a second click with Select picks it (Properties: "Step 2 of 3"), Delete takes only it out, the
 * map check says the stairs have a gap and its Fix it puts the step back; Ctrl+Z steps back through it all.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

/** A new empty project (the second one in a test: New in the toolbar, saving the first; the app reopens the last one). */
async function fresh(page: Page) {
  if (await page.getByTestId('editor').isVisible()) {
    await page.getByTestId('toolbar').getByRole('button', { name: 'New', exact: true }).click();
    const save = page.getByRole('dialog', { name: 'Save changes?' });
    if (await save.isVisible().catch(() => false)) await save.getByRole('button', { name: 'Save', exact: true }).click();
  } else {
    await page.goto('/');
    await page.getByTestId('new-project').click();
  }
  await page.getByTestId('project-name-input').fill('Steps');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    // One long room (inside x 3..28, y 5..12).
    window.sfm.createRoom(2, 4, 28, 10);
    window.sfm.placePlayerStart(5, 10);
  });
  await page.getByTestId('view-mode-map').click();
  await page.evaluate(() => window.sfm.setView({ zoom: 20, x: 0, y: 0 }));
}

/** The map as saved, its made-up ids numbered in order (two projects never share ids). */
const savedMap = (page: Page) =>
  page.evaluate(() => {
    const ids = new Map<string, string>();
    const json = JSON.stringify(window.sfm.getLevel()).replace(/"([a-z]{3}_[0-9a-z]{10})"/g, (_, id: string) => {
      if (!ids.has(id)) ids.set(id, `#${ids.size}`);
      return `"${ids.get(id)}"`;
    });
    return JSON.parse(json) as unknown;
  });

async function stepsTool(page: Page) {
  await page.locator('.tool-btn[data-tool="stairs"]').click();
  await page.getByTestId('opt-stairs-mode').getByRole('radio', { name: 'One step at a time', exact: true }).click();
}

async function clickMap(page: Page, x: number, y: number) {
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const v = await page.evaluate(() => window.sfm.getView());
  await page.mouse.click(box.x + v.x + (x + 0.5) * v.zoom, box.y + v.y + (y + 0.5) * v.zoom);
}

// Right over the steps, looking down: a step's top is in sight (Select clicks).
const CAM = { x: 9.5, y: 8.5, z: 7.5, yaw: 0, pitch: -80 };
// East of them, low, looking back west a little down (yaw and pitch in degrees; z in height steps, 8 a cell): the
// floor where the next step goes, 3 to 5 cells off, is 7 to 12 degrees under the eye, and never behind the steps
// already there.
const CAM_BACK = { x: 13.5, y: 8.5, z: 5, yaw: 180, pitch: -20 };

async function click3d(page: Page, x: number, y: number) {
  await page.evaluate((c) => window.sfm.view.setCamera(c), CAM_BACK);
  const p = await page.evaluate(([x, y]) => window.sfm.view.screenPoint(x + 0.5, y + 0.5, 0), [x, y] as const);
  expect(p, `${x}, ${y} is in sight`).not.toBeNull();
  await page.mouse.move(p!.x - 2, p!.y);
  await page.mouse.move(p!.x, p!.y);
  await expect(page.getByTestId('view3d-wrap')).toHaveAttribute('data-cell', `0:${x},${y}`);
  await page.mouse.click(p!.x, p!.y);
}

const row8 = (page: Page) =>
  page.evaluate(() => {
    const f = window.sfm.getLevel()!.floors[0];
    return [7, 8, 9, 10, 11].map((x) => f.cells[8 * f.width + x].floorHeight);
  });

test('one step at a time: three clicks on the map and in 3D make the same staircase', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page);
  await stepsTool(page);
  for (const x of [8, 9, 10]) await clickMap(page, x, 8);
  expect(await row8(page)).toEqual([0, 1, 2, 3, 0]);
  const onMap = await savedMap(page);

  await fresh(page);
  await stepsTool(page);
  // The 3D picture must show this map before a click: one a moment behind lets the click go ("click again", Q3D-4).
  const builds = () => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0);
  const before = await builds();
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(builds).toBeGreaterThan(before);
  const build = page.getByTestId('view3d-build');
  if ((await build.getAttribute('aria-pressed')) !== 'true') await build.click();
  for (const x of [8, 9, 10]) {
    const drawn = await builds();
    await click3d(page, x, 8);
    await expect.poll(() => row8(page)).toEqual([0, 1, 2, 3, 0].map((h, k) => (k <= x - 7 ? h : 0)));
    await expect.poll(builds).toBeGreaterThan(drawn);
  }
  await expect.poll(() => savedMap(page)).toEqual(onMap);
  expect(errors).toEqual([]);
});

/** Three steps (1, 2, 3 at x 8..10, y 8) put down with "One step at a time" on the map, then the Select tool. */
async function threeSteps(page: Page) {
  await fresh(page);
  await stepsTool(page);
  for (const x of [8, 9, 10]) await clickMap(page, x, 8);
  await page.locator('.tool-btn[data-tool="select"]').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('stairs-props')).toHaveCount(0);
}

test('one step: a second click selects it (Step 2 of 3), Delete takes only it out, the same on the map and in 3D; the map check puts it back', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await threeSteps(page);
  await clickMap(page, 9, 8);
  // The first click: the whole staircase.
  await expect(page.getByTestId('stairs-summary')).toHaveText('Stairs: 3 steps, height 0 → 3');
  // A click of its own, not a double click (a double click on stairs takes the whole staircase, as before).
  await page.waitForTimeout(600);
  await clickMap(page, 9, 8);
  await expect(page.getByTestId('step-summary')).toHaveText('Step 2 of 3, height 2');
  await page.keyboard.press('Delete');
  await expect.poll(() => row8(page)).toEqual([0, 1, 0, 3, 0]);
  const onMap = await savedMap(page);

  await threeSteps(page);
  const before = await page.evaluate(() => window.sfm.view.sample()?.builds ?? 0);
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(before);
  const build = page.getByTestId('view3d-build');
  if ((await build.getAttribute('aria-pressed')) !== 'true') await build.click();
  // The step's top, at its height (2).
  await page.evaluate((c) => window.sfm.view.setCamera(c), CAM);
  const p = (await page.evaluate(() => window.sfm.view.screenPoint(9.5, 8.5, 2)))!;
  await page.mouse.move(p.x - 2, p.y);
  await page.mouse.move(p.x, p.y);
  await expect(page.getByTestId('view3d-wrap')).toHaveAttribute('data-cell', '0:9,8');
  await page.mouse.click(p.x, p.y);
  // The first click: the whole staircase.
  await expect(page.getByTestId('stairs-summary')).toHaveText('Stairs: 3 steps, height 0 → 3');
  await page.waitForTimeout(600);
  await page.mouse.click(p.x, p.y);
  await expect(page.getByTestId('step-summary')).toHaveText('Step 2 of 3, height 2');
  await page.keyboard.press('Delete');
  await expect.poll(() => row8(page)).toEqual([0, 1, 0, 3, 0]);
  await expect.poll(() => savedMap(page)).toEqual(onMap);

  // The map check: a gap, and Fix it puts the step back (one undo step).
  await page.getByTestId('view-mode-map').click();
  // (A click on the tab already open would fold it away.)
  const tab = page.getByTestId('bottom-tab-problems');
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  const gap = page.getByTestId('problem-stairs-step');
  await expect(gap).toContainText('Stairs have a gap: step 2 of 3 is down at height 0');
  await gap.getByTestId('fix-stairs-step').click();
  await expect.poll(() => row8(page)).toEqual([0, 1, 2, 3, 0]);
  await expect(page.getByTestId('problem-stairs-step')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect.poll(() => row8(page)).toEqual([0, 1, 0, 3, 0]);
  expect(errors).toEqual([]);
});
