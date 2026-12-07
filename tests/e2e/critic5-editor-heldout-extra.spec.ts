/**
 * Critic 5 (editor), held-out tests added after the first mutant pass (two mutants survived every test):
 * HO15 the floor-below view on Floor 2 shows the stairs that come up to it, not stairs that stay in a room
 * below, and the "Floor below" switch hides it (what the map draws is read by watching its text calls, read
 * only); HO16 crossing staircases that meet at the same height. The maps are built with the mouse.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors, newProject } from './helpers';

async function drag(page: Page, key: string | null, from: [number, number], to: [number, number]) {
  if (key) await page.keyboard.press(key);
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.mouse.up();
}

/** The "stairs up from …" labels drawn in one fresh frame, as distinct positions. */
async function belowLabels(page: Page) {
  await page.evaluate(() => ((window as unknown as { __texts: string[] }).__texts = []));
  for (const [x, y] of [
    [30, 25],
    [31, 26],
    [30, 27],
  ])
    await page.mouse.move(...(Object.values(await cellPoint(page, x, y)) as [number, number]));
  await page.waitForTimeout(200);
  return page.evaluate(() => [...new Set((window as unknown as { __texts: string[] }).__texts)]);
}

test('HO15 EDT-43/S9: on Floor 2 the floor below shows the stairs that come up to it (once), not low stairs that stay below; the switch hides it', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, 'HO15', 'empty');
  await page.evaluate(() => window.sfm.setView({ zoom: 18, x: 20, y: 20 }));
  await page.evaluate(() => {
    const w = window as unknown as { __texts: string[] };
    w.__texts = [];
    const orig = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (this: CanvasRenderingContext2D, text: string, x: number, y: number, max?: number) {
      if (/stairs up from/.test(String(text))) w.__texts.push(`${text}@${Math.round(x)},${Math.round(y)}`);
      return max === undefined ? orig.call(this, text, x, y) : orig.call(this, text, x, y, max);
    };
  });
  await drag(page, 'r', [2, 2], [40, 30]);
  await page.getByTestId('floor-add-top').click();
  await drag(page, 'r', [2, 2], [40, 30]);
  await page.getByTestId('floor-0').click();
  await page.keyboard.press('p');
  await clickCell(page, 20, 15);
  await drag(page, 's', [5, 8], [16, 8]); // up to Floor 2
  // low stairs that stay on the Ground floor: up onto a platform 3 high (Select, PgUp x3)
  await drag(page, 'v', [9, 18], [11, 22]);
  await page.getByTestId('map-canvas').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('PageUp');
  await drag(page, 's', [4, 20], [9, 20]);
  const low = await page.evaluate(() => [4, 5, 6, 7, 8, 9].map((x) => window.sfm.getLevel()!.floors[0].cells[20 * 48 + x].floorHeight));
  expect(low.filter((h) => h > 0 && h < 3).length, `low stairs built: ${low}`).toBeGreaterThanOrEqual(2);
  expect(await belowLabels(page), 'none drawn on the Ground floor itself').toEqual([]);
  await page.getByTestId('floor-1').click();
  const shown = await belowLabels(page);
  expect(shown.length, `labels: ${shown.join(' | ')}`).toBe(1);
  expect(shown[0]).toMatch(/^stairs up from Ground floor@/);
  await page.getByTestId('layer-below').click();
  expect(await belowLabels(page), 'hidden by the switch').toEqual([]);
  await page.getByTestId('layer-below').click();
  expect((await belowLabels(page)).length, 'shown again').toBe(1);
  expect(errors).toEqual([]);
});

async function line(page: Page, a: [number, number], b: [number, number]) {
  return page.evaluate(
    ([a, b]) => {
      const floor = window.sfm.getLevel()!.floors[0];
      const out: (number | string)[] = [];
      const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      for (let k = 0; k <= n; k++) {
        const x = a[0] + Math.sign(b[0] - a[0]) * k;
        const y = a[1] + Math.sign(b[1] - a[1]) * k;
        const c = floor.cells[y * floor.width + x];
        out.push(c.kind !== 'floor' ? c.kind : c.floorHeight);
      }
      return out;
    },
    [a, b] as const,
  );
}

async function removeAt(page: Page, x: number, y: number) {
  await clickCell(page, x, y, { button: 'right' });
  const item = page.locator('.context-menu').getByRole('menuitem', { name: /^Remove stairs$/ });
  await expect(item).toBeVisible();
  await item.click();
}

test('HO16 EDT-43: crossing staircases that meet at the same height: removing either, in either order, takes all of it and leaves the other whole', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, 'HO16', 'empty');
  await page.evaluate(() => window.sfm.setView({ zoom: 22, x: 20, y: 20 }));
  await drag(page, 'r', [2, 2], [30, 24]);
  await page.keyboard.press('p');
  await clickCell(page, 25, 20);
  await drag(page, 's', [4, 15], [14, 15]);
  await drag(page, 's', [9, 10], [9, 20]);
  const rx = await line(page, [3, 15], [15, 15]);
  const cy = await line(page, [9, 9], [9, 21]);
  console.log('HO16 built', JSON.stringify({ rx, cy }));
  // they meet at the same height: both climb through the crossing
  expect(rx[6]).toBe(cy[6]);
  const raised = (r: (number | string)[]) => r.filter((h, i) => i !== 6 && typeof h === 'number' && h !== 0);
  await removeAt(page, 6, 15);
  const a = { east: raised(await line(page, [3, 15], [15, 15])), south: await line(page, [9, 9], [9, 21]) };
  await page.keyboard.press('Control+z');
  await removeAt(page, 9, 12);
  const b = { east: await line(page, [3, 15], [15, 15]), south: raised(await line(page, [9, 9], [9, 21])) };
  console.log('HO16 removed', JSON.stringify({ a, b }));
  expect(a, 'east removed').toEqual({ east: [], south: cy });
  expect(b, 'south removed').toEqual({ east: rx, south: [] });
  expect(errors).toEqual([]);
});

test('HO17 EDT-42: stairs dragged across a window leave the window exactly as it was (its sill and lintel too)', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, 'HO17', 'empty');
  await page.evaluate(() => window.sfm.setView({ zoom: 24, x: 20, y: 20 }));
  await drag(page, 'r', [2, 2], [12, 14]);
  await drag(page, 'r', [12, 2], [24, 14]);
  await page.keyboard.press('w');
  await clickCell(page, 12, 9);
  const before = await page.evaluate(() => window.sfm.getCell(12, 9));
  expect(before?.window, 'a window was made with the Window tool').toBeTruthy();
  await drag(page, 's', [7, 9], [17, 9]);
  const after = await page.evaluate(() => window.sfm.getCell(12, 9));
  expect(after).toEqual(before);
  expect(errors).toEqual([]);
});

/** The map canvas pixels over one cell (read only). */
async function cellPixels(page: Page, x: number, y: number) {
  const p = await cellPoint(page, x, y);
  return page.evaluate(
    ([px, py]) => {
      const c = document.querySelector('[data-testid="map-canvas"]') as HTMLCanvasElement;
      const r = c.getBoundingClientRect();
      const k = c.width / r.width;
      const half = Math.round(10 * k);
      const d = c.getContext('2d')!.getImageData(Math.round((px - r.left) * k) - half, Math.round((py - r.top) * k) - half, half * 2, half * 2).data;
      return Array.from(d);
    },
    [p.x, p.y] as const,
  );
}
const differ = (a: number[], b: number[]) => {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++;
  return n / (a.length / 4);
};

test('HO18 EDT-39: a Level Exit dragged onto the player start does not hide the start marker (the start is drawn on top)', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, 'HO18', 'empty');
  await page.evaluate(() => window.sfm.setView({ zoom: 28, x: 20, y: 20 }));
  await drag(page, 'r', [3, 3], [22, 12]);
  await page.keyboard.press('p');
  await clickCell(page, 5, 7);
  await page.keyboard.press('x');
  await clickCell(page, 14, 7);
  await page.keyboard.press('v');
  await clickCell(page, 18, 10);
  await page.mouse.move(...(Object.values(await cellPoint(page, 20, 11)) as [number, number]));
  await page.waitForTimeout(150);
  const startAlone = await cellPixels(page, 5, 7);
  const floorOnly = await cellPixels(page, 8, 7);
  const exitAlone = await cellPixels(page, 14, 7);
  await drag(page, null, [14, 7], [5, 7]);
  expect(await page.evaluate(() => window.sfm.things().filter((t) => Math.floor(t.x) === 5 && Math.floor(t.y) === 7).length), 'both on the start cell').toBe(2);
  await clickCell(page, 18, 10);
  await page.mouse.move(...(Object.values(await cellPoint(page, 20, 11)) as [number, number]));
  await page.waitForTimeout(150);
  const both = await cellPixels(page, 5, 7);
  const vsStart = differ(both, startAlone);
  const vsExit = differ(both, exitAlone);
  console.log('HO18', JSON.stringify({ startVsFloor: differ(startAlone, floorOnly), exitVsFloor: differ(exitAlone, floorOnly), vsStart, vsExit }));
  expect(vsStart, 'the cell looks like the start marker').toBeLessThan(vsExit);
  expect(errors).toEqual([]);
});
