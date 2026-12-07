/**
 * Critic 5 (editor) probes: offset side-by-side stairs (the second drawn one cell later), an opening painted by hand
 * on Floor 2 (Floors tab -> Opening, Floor tool) with stairs dragged inside it, stairs dragged on Floor 2 towards
 * the Ground floor. Script calls only read state, set the view, or move the player in Playtest.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors, newProject, openTab } from './helpers';

const SHOTS = '.agents/critic5-editor/shots';

async function fresh(page: Page, name: string, zoom = 22) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, 'empty');
  await page.evaluate((z) => window.sfm.setView({ zoom: z, x: 20, y: 20 }), zoom);
}

async function drag(page: Page, key: string | null, from: [number, number], to: [number, number], shot?: string) {
  if (key) await page.keyboard.press(key);
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  if (shot) await page.screenshot({ path: `${SHOTS}/${shot}` });
  await page.mouse.up();
}

async function line(page: Page, a: [number, number], b: [number, number], f = 0) {
  return page.evaluate(
    ([a, b, f]) => {
      const floor = window.sfm.getLevel()!.floors[f];
      const out: (number | string)[] = [];
      const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      for (let k = 0; k <= n; k++) {
        const x = a[0] + Math.sign(b[0] - a[0]) * k;
        const y = a[1] + Math.sign(b[1] - a[1]) * k;
        const c = floor.cells[y * floor.width + x];
        out.push(c.kind !== 'floor' ? c.kind : c.floor === 'open' ? 'hole' : c.floorHeight);
      }
      return out;
    },
    [a, b, f] as const,
  );
}

async function menuPick(page: Page, x: number, y: number, name: RegExp) {
  await clickCell(page, x, y, { button: 'right' });
  const item = page.locator('.context-menu').getByRole('menuitem', { name });
  await expect(item).toBeVisible();
  await item.click();
}

const lastToast = (page: Page) =>
  page.evaluate(() => {
    const all = document.querySelectorAll('[data-testid="toasts"] .toast');
    return all.length ? (all[all.length - 1] as HTMLElement).innerText : '';
  });
const problems = (page: Page) => page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info').map((p) => `${p.id}: ${p.message}`));

test('M1 two staircases side by side, the second drawn one cell later: Remove stairs on either takes all of it and nothing of the other', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Offset pair');
  await drag(page, 'r', [2, 2], [30, 20]);
  await drag(page, 's', [5, 6], [12, 6]);
  await drag(page, 's', [6, 7], [13, 7]);
  const r6 = await line(page, [4, 6], [14, 6]);
  const r7 = await line(page, [4, 7], [14, 7]);
  console.log('M1 built', JSON.stringify({ r6, r7 }));
  await page.screenshot({ path: `${SHOTS}/m1-offset-pair.png` });
  await menuPick(page, 9, 7, /^Remove stairs$/);
  const a6 = await line(page, [4, 6], [14, 6]);
  const a7 = await line(page, [4, 7], [14, 7]);
  await page.screenshot({ path: `${SHOTS}/m1-offset-pair-second-removed.png` });
  await page.keyboard.press('Control+z');
  await menuPick(page, 9, 6, /^Remove stairs$/);
  const b6 = await line(page, [4, 6], [14, 6]);
  const b7 = await line(page, [4, 7], [14, 7]);
  console.log('M1 removed second', JSON.stringify({ a6, a7 }), 'removed first', JSON.stringify({ b6, b7 }));
  expect({ a6, a7: a7.filter((h) => typeof h === 'number' && h > 0) }, 'second removed: all of it, the first whole').toEqual({ a6: r6, a7: [] });
  expect({ b6: b6.filter((h) => typeof h === 'number' && h > 0), b7 }, 'first removed: all of it, the second whole').toEqual({ b6: [], b7: r7 });
  expect(errors).toEqual([]);
});

test('M2 an opening painted by hand on Floor 2 (Floors tab -> Opening, Floor tool); stairs dragged part-way inside it come up through it; walked', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Painted opening');
  await drag(page, 'r', [2, 2], [26, 16]);
  await page.getByTestId('floor-add-top').click();
  await drag(page, 'r', [2, 2], [26, 16]);
  // paint the opening x 10..14 on row 8
  await openTab(page, 'floors');
  await page.getByTestId('tex-search').fill('opening');
  await page.getByTestId('tex-open').click();
  await page.getByTestId('tex-search').fill('');
  await page.locator('[data-tool="floor"]').click();
  await drag(page, null, [10, 8], [14, 8]);
  const hole = await line(page, [8, 8], [16, 8], 1);
  console.log('M2 floor 2 row 8', JSON.stringify(hole));
  // back to a normal floor texture for the rest
  await page.getByTestId('tex-search').fill('concrete');
  await page.locator('[data-testid^="tex-floor_concrete"]').first().click().catch(() => {});
  await page.getByTestId('tex-search').fill('');
  await page.getByTestId('floor-0').click();
  await page.keyboard.press('p');
  await clickCell(page, 4, 4);
  // stairs from the start of the opening to its middle only
  await page.locator('[data-tool="stairs"]').click();
  await drag(page, null, [10, 8], [12, 8], 'm2-stairs-part-way-in-opening-preview.png');
  const g = await line(page, [8, 8], [16, 8], 0);
  const u = await line(page, [8, 8], [16, 8], 1);
  console.log('M2 after drag', JSON.stringify({ g, u }), JSON.stringify(await lastToast(page)), JSON.stringify(await problems(page)));
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  const w = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 8.5, 0);
    p.face(0);
    const s = p.simulate({ forward: 1 }, 6);
    return { x: +s.x.toFixed(2), z: +s.z.toFixed(2), floor: s.floor };
  });
  console.log('M2 walk', JSON.stringify(w));
  await page.evaluate(() => window.sfm.play.stop());
  expect(g).toContain(10);
  expect(w.floor).toBe(1);
  // and dragged the other way inside it (from its east end to its middle)
  await page.keyboard.press('Control+z');
  await page.locator('[data-tool="stairs"]').click();
  await drag(page, null, [14, 8], [12, 8], 'm2-stairs-part-way-in-opening-westward-preview.png');
  const g2 = await line(page, [8, 8], [16, 8], 0);
  console.log('M2 westward', JSON.stringify(g2), JSON.stringify(await lastToast(page)));
  expect(g2).toContain(10);
  expect(errors).toEqual([]);
});

test('M3 on Floor 2, the owner drags stairs towards an opening to go down to the Ground floor: what happens?', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Down from Floor 2');
  await drag(page, 'r', [2, 2], [26, 16]);
  await page.keyboard.press('p');
  await clickCell(page, 4, 4);
  await page.getByTestId('floor-add-top').click();
  await drag(page, 'r', [2, 2], [26, 16]);
  await drag(page, 's', [16, 8], [5, 8], 'm3-floor2-down-preview.png');
  const f1 = await line(page, [4, 8], [17, 8], 1);
  const f0 = await line(page, [4, 8], [17, 8], 0);
  console.log('M3', JSON.stringify({ f1, f0 }), JSON.stringify(await lastToast(page)), JSON.stringify(await problems(page)));
  expect(errors).toEqual([]);
});
