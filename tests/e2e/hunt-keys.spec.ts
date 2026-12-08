import { expect, test, type Page } from '@playwright/test';
import { clickCell, dragCells } from './helpers';

// HUNT probes: the keyboard shortcuts the editor lists (Settings → Keyboard shortcuts) each do what they say.
function collectAll(page: Page): string[] {
  const out: string[] = [];
  page.on('pageerror', (e) => out.push(`pageerror: ${String(e)}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') out.push(`${m.type()}: ${m.text()}`);
  });
  return out;
}

async function setup(page: Page) {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    const s = window.sfm;
    s.createRoom(6, 6, 9, 7);
    s.createRoom(22, 6, 9, 7);
    s.placePlayerStart(8, 9, 0);
    s.setView({ x: 20, y: 20, zoom: 22 });
  });
}

test('listed shortcuts: each does what the list says', async ({ page }) => {
  const log = collectAll(page);
  const problems: string[] = [];
  await setup(page);
  const canvas = page.getByTestId('map-canvas');
  await canvas.hover();
  const view = () => page.evaluate(() => window.sfm.getView());
  // ? opens the list of keys.
  await page.keyboard.press('Shift+Slash');
  if (!(await page.getByTestId('settings-dialog').isVisible())) problems.push('? did not open the list of keys');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('settings-dialog')).toBeHidden();
  // + / − / 0 zoom.
  await canvas.hover();
  let v = await view();
  await page.keyboard.press('Equal');
  let v2 = await view();
  if (!(v2.zoom > v.zoom)) problems.push(`+ did not zoom in (${v.zoom} -> ${v2.zoom})`);
  v = v2;
  await page.keyboard.press('Minus');
  v2 = await view();
  if (!(v2.zoom < v.zoom)) problems.push(`- did not zoom out (${v.zoom} -> ${v2.zoom})`);
  await page.keyboard.press('Shift+Equal');
  const v3 = await view();
  if (!(v3.zoom > v2.zoom)) problems.push(`Shift+= ("+") did not zoom in (${v2.zoom} -> ${v3.zoom})`);
  await page.keyboard.press('NumpadAdd');
  const v4 = await view();
  if (!(v4.zoom > v3.zoom)) problems.push(`numpad + did not zoom in (${v3.zoom} -> ${v4.zoom})`);
  await page.keyboard.press('NumpadSubtract');
  const v5 = await view();
  if (!(v5.zoom < v4.zoom)) problems.push(`numpad - did not zoom out (${v4.zoom} -> ${v5.zoom})`);
  await page.keyboard.press('Digit0');
  const fit = await view();
  await page.keyboard.press('Digit0');
  const whole = await view();
  if (fit.zoom === whole.zoom && fit.x === whole.x) problems.push('0 again did not show the whole map');
  // Arrow keys move the view.
  v = await view();
  await page.keyboard.press('ArrowRight');
  v2 = await view();
  if (v2.x === v.x) problems.push('ArrowRight did not move the view');
  await page.evaluate(() => window.sfm.setView({ x: 20, y: 20, zoom: 22 }));
  // Ctrl+A selects the whole map, Delete erases it, Ctrl+Z puts it back.
  await canvas.hover();
  await page.keyboard.press('v');
  await clickCell(page, 10, 9);
  await page.keyboard.press('Control+a');
  const before = await page.evaluate(() => JSON.stringify(window.sfm.getLevel()));
  await page.keyboard.press('Delete');
  const cleared = await page.evaluate(() => window.sfm.getCell(10, 9)!.kind);
  if (cleared !== 'empty') problems.push(`Ctrl+A then Delete left cell 10,9 ${cleared}`);
  await page.keyboard.press('Control+z');
  if ((await page.evaluate(() => JSON.stringify(window.sfm.getLevel()))) !== before) problems.push('Ctrl+Z after Delete did not put the map back');
  await page.keyboard.press('Control+Shift+z');
  const again = await page.evaluate(() => window.sfm.getCell(10, 9)!.kind);
  if (again !== 'empty') problems.push('Ctrl+Shift+Z did not redo the Delete');
  await page.keyboard.press('Control+z');
  // Escape clears the selection.
  await dragCells(page, [7, 7], [9, 9]);
  await page.keyboard.press('Escape');
  // Page Up raises the selected floor cells.
  await dragCells(page, [7, 7], [9, 9]);
  const h0 = await page.evaluate(() => window.sfm.getCell(8, 8)!.floorHeight);
  await page.keyboard.press('PageUp');
  const h1 = await page.evaluate(() => window.sfm.getCell(8, 8)!.floorHeight);
  if (!(h1 > h0)) problems.push(`PageUp did not raise the selected floor (${h0} -> ${h1})`);
  await page.keyboard.press('PageDown');
  const h2 = await page.evaluate(() => window.sfm.getCell(8, 8)!.floorHeight);
  if (h2 !== h0) problems.push(`PageDown did not lower it back (${h1} -> ${h2})`);
  // [ and ] change the brush size (Wall tool).
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await page.keyboard.press('BracketRight');
  await page.keyboard.press('BracketRight');
  await clickCell(page, 25, 9);
  const painted = await page.evaluate(() => [24, 25, 26].map((x) => window.sfm.getCell(x, 9)!.kind).join(','));
  if (painted === 'floor,wall,floor') problems.push(`] did not make the brush bigger (${painted})`);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('BracketLeft');
  await page.keyboard.press('BracketLeft');
  // Shift+G grid, 3 switches the view.
  await page.keyboard.press('Digit3');
  const mode = await page.evaluate(() => window.sfm.view.mode());
  if (mode === 'map') problems.push(`3 did not switch the view (${mode})`);
  await page.screenshot({ path: '.agents/hunt/shots/keys-3.png' });
  console.log('mode after 3', mode);
  console.log('PROBLEMS', JSON.stringify(problems, null, 1));
  console.log('LOG', JSON.stringify(log, null, 1));
  expect(problems).toEqual([]);
  expect(log).toEqual([]);
});
