/**
 * Critic 4 (editor) probes: stairs by hand, as a first-time owner. Records what happens (console + shots);
 * the held-out file holds the asserting tests.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors } from './helpers';

const SHOTS = '.agents/critic4-editor/shots';

async function row(page: Page, y: number, x0: number, x1: number, f = -1) {
  return page.evaluate(
    ([y, x0, x1, f]) => {
      const level = window.sfm.getLevel()!;
      const cur = window.sfm.floors().find((x) => x.current)!.id;
      const floor = f === -1 ? level.floors.find((fl) => fl.id === cur)! : level.floors[f];
      const out: (number | string)[] = [];
      for (let x = x0; x <= x1; x++) {
        const c = floor.cells[y * floor.width + x];
        out.push(c.kind === 'floor' ? (c.floor === 'open' ? 'opening' : c.door ? `door${c.floorHeight}` : c.window ? 'window' : c.floorHeight) : c.kind);
      }
      return out;
    },
    [y, x0, x1, f] as const,
  );
}

async function drag(page: Page, from: [number, number], to: [number, number], shot?: string, tool = 's') {
  if (tool) await page.keyboard.press(tool);
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  if (shot) await page.screenshot({ path: `${SHOTS}/${shot}` });
  await page.mouse.up();
}

async function fresh(page: Page, build: string) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (src) => {
    await window.sfm.newProject('Probe', 'empty');
    // eslint-disable-next-line no-new-func
    await new Function('sfm', src)(window.sfm);
  }, build);
  await expect(page.getByTestId('editor')).toBeVisible();
}

const menuLabels = (page: Page) => page.locator('.context-menu [role="menuitem"]').allInnerTexts();
const toasts = (page: Page) => page.getByTestId('toasts').innerText().catch(() => '');
const probs = (page: Page) => page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}: ${p.message}`));

test('P1 rooms at different heights: drag, menu, remove, undo, redo', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(
    page,
    `sfm.createRoom(4,4,10,8); sfm.createRoom(19,4,8,8,{floorHeight:4}); sfm.connect({x:12,y:7},{x:20,y:7}); sfm.placePlayerStart(6,7,0); sfm.setView({zoom:30,x:20,y:20});`,
  );
  await drag(page, [13, 7], [19, 7], 'p1-01-preview.png');
  console.log('P1 built', JSON.stringify(await row(page, 7, 11, 21)));
  console.log('P1 toasts', await toasts(page));
  await clickCell(page, 16, 7, { button: 'right' });
  console.log('P1 menu', JSON.stringify(await menuLabels(page)));
  await page.screenshot({ path: `${SHOTS}/p1-02-menu.png` });
  await page.locator('.context-menu').getByRole('menuitem', { name: /^Remove stairs/ }).click();
  console.log('P1 removed', JSON.stringify(await row(page, 7, 11, 21)));
  await page.screenshot({ path: `${SHOTS}/p1-03-removed.png` });
  await page.keyboard.press('Control+z');
  console.log('P1 undo', JSON.stringify(await row(page, 7, 11, 21)));
  await page.keyboard.press('Control+y');
  console.log('P1 redo', JSON.stringify(await row(page, 7, 11, 21)));
  await page.keyboard.press('Control+z');
  // Drag the other way (from the high room down into the low one)
  await page.keyboard.press('Control+z');
  console.log('P1 after 2 undos', JSON.stringify(await row(page, 7, 11, 21)));
  await drag(page, [19, 7], [13, 7], 'p1-04-preview-reverse.png');
  console.log('P1 reverse built', JSON.stringify(await row(page, 7, 11, 21)), await toasts(page));
  console.log('P1 problems', JSON.stringify(await probs(page)));
  console.log('P1 errors', JSON.stringify(errors));
});

test('P2 stairs over empty space, up and down', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, `sfm.createRoom(2,2,8,10); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:28,x:20,y:20});`);
  await drag(page, [9, 6], [15, 6], 'p2-01-preview-empty.png');
  console.log('P2 up into empty', JSON.stringify(await row(page, 5, 8, 17)), JSON.stringify(await row(page, 6, 8, 17)), JSON.stringify(await row(page, 7, 8, 17)));
  console.log('P2 toasts', await toasts(page));
  await page.screenshot({ path: `${SHOTS}/p2-02-built-empty.png` });
  console.log('P2 problems', JSON.stringify(await probs(page)));
  await clickCell(page, 12, 6, { button: 'right' });
  console.log('P2 menu', JSON.stringify(await menuLabels(page)));
  await page.locator('.context-menu').getByRole('menuitem', { name: /^Remove stairs/ }).click();
  console.log('P2 removed', JSON.stringify(await row(page, 6, 8, 17)));
  await page.screenshot({ path: `${SHOTS}/p2-03-removed-empty.png` });
  console.log('P2 problems after', JSON.stringify(await probs(page)));
  // Optional: down
  await page.keyboard.press('s');
  await page.getByTestId('opt-stairs-more').click();
  await page.screenshot({ path: `${SHOTS}/p2-04-options.png` });
  console.log('P2 options text', await page.getByTestId('tool-options').innerText().catch(() => 'no tool-options testid'));
  console.log('P2 errors', JSON.stringify(errors));
});

test('P3 to the floor above by hand, floor below view, switch, remove from above', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(
    page,
    `sfm.createRoom(2,2,22,10); sfm.addFloor('top'); sfm.switchFloor(1); sfm.createRoom(2,2,22,10); sfm.createRoom(26,2,8,8); sfm.switchFloor(0); sfm.createStairs({x:4,y:4},{x:6,y:4}); sfm.placePlayerStart(4,6,0); sfm.setView({zoom:28,x:20,y:20});`,
  );
  await drag(page, [4, 8], [15, 8], 'p3-01-preview-floor2.png');
  console.log('P3 built f0', JSON.stringify(await row(page, 8, 3, 16, 0)));
  console.log('P3 f1', JSON.stringify(await row(page, 8, 3, 16, 1)));
  console.log('P3 toasts', await toasts(page));
  console.log('P3 problems', JSON.stringify(await probs(page)));
  await page.evaluate(() => window.sfm.switchFloor(1));
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}/p3-02-floor2-below-on.png` });
  await clickCell(page, 5, 4, { button: 'right' });
  console.log('P3 menu over small stairs from floor 1 (do not reach floor 2)', JSON.stringify(await menuLabels(page)));
  await page.keyboard.press('Escape');
  await clickCell(page, 13, 8, { button: 'right' });
  console.log('P3 menu on opening', JSON.stringify(await menuLabels(page)));
  await page.screenshot({ path: `${SHOTS}/p3-03-floor2-menu.png` });
  await page.keyboard.press('Escape');
  await clickCell(page, 15, 8, { button: 'right' });
  console.log('P3 menu on landing (top stair under)', JSON.stringify(await menuLabels(page)));
  await page.keyboard.press('Escape');
  await page.getByTestId('layer-below').click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}/p3-04-floor2-below-off.png` });
  console.log('P3 below tip', await page.getByTestId('layer-below').getAttribute('data-tip'), await page.getByTestId('layer-below').getAttribute('title'), await page.getByTestId('layer-below').getAttribute('aria-label'));
  await page.getByTestId('layer-below').click();
  // Remove with the eraser from floor 2: right-click eraser on the opening
  await page.getByTestId('right-erase').click();
  await clickCell(page, 10, 8, { button: 'right' });
  console.log('P3 after right-erase on floor 2 opening: f0', JSON.stringify(await row(page, 8, 3, 16, 0)), 'f1', JSON.stringify(await row(page, 8, 3, 16, 1)));
  await page.keyboard.press('Control+z');
  await page.getByTestId('right-erase').click();
  // Del with Select on floor 2 over the opening
  await page.keyboard.press('v');
  await clickCell(page, 10, 8);
  console.log('P3 props title on floor-2 opening', await page.getByTestId('properties').locator('.panel-head h2').innerText());
  await page.getByTestId('map-canvas').focus();
  await page.keyboard.press('Delete');
  console.log('P3 after Del on floor 2 opening: f0', JSON.stringify(await row(page, 8, 3, 16, 0)), 'f1', JSON.stringify(await row(page, 8, 3, 16, 1)));
  await page.keyboard.press('Control+z');
  // Erase tool on floor 2 over opening
  await page.keyboard.press('e');
  await clickCell(page, 10, 8);
  console.log('P3 after Erase tool on floor 2 opening: f0', JSON.stringify(await row(page, 8, 3, 16, 0)), 'f1', JSON.stringify(await row(page, 8, 3, 16, 1)));
  await page.keyboard.press('Control+z');
  console.log('P3 final f0', JSON.stringify(await row(page, 8, 3, 16, 0)), 'f1', JSON.stringify(await row(page, 8, 3, 16, 1)));
  console.log('P3 errors', JSON.stringify(errors));
});
