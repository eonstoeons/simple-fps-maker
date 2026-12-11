import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, dragCells, openTab } from './helpers';

// HUNT probes: the 2D map tools one by one with the real mouse and keys. Each change: Ctrl+Z puts the map back
// exactly, Ctrl+Y brings the change back exactly; no console errors.
const SHOTS = '.agents/hunt/shots';

function collectAll(page: Page): string[] {
  const out: string[] = [];
  page.on('pageerror', (e) => out.push(`pageerror: ${String(e)}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') out.push(`${m.type()}: ${m.text()}`);
  });
  return out;
}

/** Pick a texture in the Textures panel (as view3d-parity does): the paint tools and Fill use the one picked. */
async function texture(page: Page, tab: 'floors' | 'ceilings', search: string, id: string): Promise<void> {
  await openTab(page, tab);
  await page.getByTestId('tex-search').fill(search);
  await page.getByTestId(`tex-${id}`).click();
}

const level = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getLevel()));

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
  await page.waitForTimeout(200);
}

/** Run one tool action, then undo and redo it, and report what did not come back. */
async function step(page: Page, name: string, act: () => Promise<void>, problems: string[]) {
  const before = await level(page);
  await act();
  await page.waitForTimeout(150);
  const after = await level(page);
  if (after === before) {
    problems.push(`${name}: nothing changed`);
    return;
  }
  // Undo with the keyboard: the focus on the map (as after a click there).
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  const undone = await level(page);
  if (undone !== before) problems.push(`${name}: Ctrl+Z did not put the map back (${diff(before, undone)})`);
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(150);
  const redone = await level(page);
  if (redone !== after) problems.push(`${name}: Ctrl+Y did not bring the change back (${diff(after, redone)})`);
}

function diff(a: string, b: string): string {
  const out: string[] = [];
  const walk = (x: unknown, y: unknown, path: string) => {
    if (out.length > 6 || JSON.stringify(x) === JSON.stringify(y)) return;
    if (x && y && typeof x === 'object' && typeof y === 'object') {
      for (const k of new Set([...Object.keys(x as object), ...Object.keys(y as object)])) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${path}.${k}`);
    } else out.push(`${path}: ${JSON.stringify(x)?.slice(0, 60)} -> ${JSON.stringify(y)?.slice(0, 60)}`);
  };
  walk(JSON.parse(a), JSON.parse(b), 'level');
  return out.join('; ');
}

test('2D tools: each change undoes and redoes exactly, no errors', async ({ page }) => {
  test.setTimeout(240_000);
  const log = collectAll(page);
  const problems: string[] = [];
  await setup(page);
  const key = async (k: string) => {
    await page.getByTestId('map-canvas').hover();
    await page.keyboard.press(k);
  };
  await key('r');
  await step(page, 'room', () => dragCells(page, [8, 16], [14, 21]), problems);
  await key('h');
  await step(page, 'corridor', () => dragCells(page, [12, 9], [25, 9]), problems);
  await key('d');
  await step(page, 'door', () => clickCell(page, 18, 9), problems);
  await key('b');
  await step(page, 'wall paint', () => dragCells(page, [24, 8], [27, 8]), problems);
  await key('f');
  await step(page, 'floor paint', () => dragCells(page, [24, 8], [26, 8]), problems);
  // HUNT-1: the window tool cuts only a wall with open space on both sides (10,12 had none: floor above, nothing
  // below). The wall row drawn across the second room, opened again from 24 to 26, leaves 27,8 with floor above and below.
  await key('w');
  await step(page, 'window', () => clickCell(page, 27, 8), problems);
  // New rooms already have the panel's first textures, so painting with them changes nothing: pick others first.
  await texture(page, 'ceilings', 'pressed tin', 'ceil_tin');
  await key('c');
  await step(page, 'ceiling paint', () => clickCell(page, 25, 10), problems);
  await texture(page, 'floors', 'terrazzo', 'floor_terrazzo');
  await key('g');
  await step(page, 'fill', () => clickCell(page, 10, 18), problems);
  await key('e');
  await step(page, 'erase', () => clickCell(page, 13, 20), problems);
  await key('p');
  await step(page, 'player start', () => clickCell(page, 9, 8), problems);
  await key('x');
  await step(page, 'exit', () => clickCell(page, 28, 10), problems);
  await key('s');
  await step(page, 'stairs', () => dragCells(page, [10, 17], [10, 20]), problems);
  // Place Object: a creature from the Creatures tab.
  await page.getByTestId('tab-enemies').click();
  await page.locator('[data-testid^=thing-]').first().click();
  await step(page, 'place creature', () => clickCell(page, 26, 11), problems);
  await page.getByTestId('tab-decorations').click();
  await page.locator('[data-testid^=deco-]').first().click();
  await step(page, 'place decoration', () => clickCell(page, 24, 11), problems);
  // Select: drag a box, copy, paste somewhere else, delete.
  await key('v');
  await dragCells(page, [22, 6], [30, 12]);
  await page.keyboard.press('Control+c');
  await step(
    page,
    'paste',
    async () => {
      await page.keyboard.press('Control+v');
      await page.waitForTimeout(200);
      await clickCell(page, 26, 22);
    },
    problems,
  );
  await key('v');
  await dragCells(page, [6, 6], [14, 12]);
  await step(page, 'delete selection', () => page.keyboard.press('Delete'), problems);
  await page.screenshot({ path: `${SHOTS}/tools-end.png` });
  console.log('PROBLEMS', JSON.stringify(problems, null, 1));
  console.log('LOG', JSON.stringify(log, null, 1));
  expect(problems).toEqual([]);
  expect(log).toEqual([]);
});

test('2D view: wheel zoom keeps the cell under the mouse, space-drag pans, minimap and scroll bars', async ({ page }) => {
  const log = collectAll(page);
  await setup(page);
  const canvas = page.getByTestId('map-canvas');
  const p = await cellPoint(page, 10, 9);
  await page.mouse.move(p.x, p.y);
  const v0 = await page.evaluate(() => window.sfm.getView());
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(300);
  const v1 = await page.evaluate(() => window.sfm.getView());
  const p1 = await cellPoint(page, 10, 9);
  console.log('zoom', v0.zoom, '->', v1.zoom, 'cell moved', Math.round(p1.x - p.x), Math.round(p1.y - p.y));
  expect(v1.zoom).toBeGreaterThan(v0.zoom);
  expect(Math.abs(p1.x - p.x)).toBeLessThan(v1.zoom);
  expect(Math.abs(p1.y - p.y)).toBeLessThan(v1.zoom);
  // Space + drag pans, and does not draw.
  const before = await level(page);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(p.x + 120, p.y + 60, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  const v2 = await page.evaluate(() => window.sfm.getView());
  console.log('pan', v2.x - v1.x, v2.y - v1.y);
  expect(Math.round(v2.x - v1.x)).toBe(120);
  expect(await level(page)).toBe(before);
  await canvas.screenshot({ path: `${SHOTS}/view-pan.png` });
  console.log('LOG', JSON.stringify(log, null, 1));
  expect(log).toEqual([]);
});
