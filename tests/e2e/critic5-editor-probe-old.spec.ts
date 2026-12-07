/**
 * Critic 5 (editor) probes: projects saved before stairs had numbers (Cell.stairs). O0 makes them in the old
 * standalone apps of f0b6f5e (critic 4's build, before the change) and 33b3647 (1d0b824~5), with the mouse, and
 * saves .sfm backups; O1 imports them in this build through Home -> Import project and uses the stairs by hand.
 */
import { expect, test, type Page } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cellPoint, clickCell, collectErrors } from './helpers';

const SHOTS = '.agents/critic5-editor/shots';
const ROOT = process.env.SFM_CRITIC5_ROOT ?? resolve('..');
const OLD = resolve(ROOT, 'old');

async function drag(page: Page, key: string | null, from: [number, number], to: [number, number]) {
  if (key) await page.keyboard.press(key);
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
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

/** The same layout in every app: a two-storey building with stairs side by side, crossing, and up to Floor 2. */
async function buildOld(page: Page) {
  await page.evaluate(() => window.sfm.setView({ zoom: 18, x: 20, y: 20 }));
  await drag(page, 'r', [2, 2], [40, 30]);
  await page.getByTestId('floor-add-top').click();
  await drag(page, 'r', [2, 2], [40, 30]);
  await page.getByTestId('floor-0').click();
  await page.keyboard.press('p');
  await clickCell(page, 20, 26);
  await drag(page, 's', [5, 6], [12, 6]);
  await drag(page, 's', [5, 7], [12, 7]);
  await drag(page, 's', [4, 15], [14, 15]);
  await drag(page, 's', [9, 11], [9, 21]);
  await drag(page, 's', [22, 10], [33, 10]);
}

for (const commit of ['f0b6f5e', '33b3647']) {
  test(`O0 make an old project in the ${commit} app`, async ({ page }) => {
    test.setTimeout(240_000);
    const file = resolve(OLD, `app-${commit}.html`);
    test.skip(!existsSync(file), 'old app not extracted');
    await page.goto(pathToFileURL(file).href, { timeout: 180_000 });
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
    await page.evaluate(async () => {
      await window.sfm.newProject('Old stairs', 'empty');
    });
    await expect(page.getByTestId('editor')).toBeVisible();
    await buildOld(page);
    const rows = {
      r6: await line(page, [4, 6], [13, 6]),
      r7: await line(page, [4, 7], [13, 7]),
      rx: await line(page, [3, 15], [15, 15]),
      cy: await line(page, [9, 10], [9, 22]),
      up: await line(page, [21, 10], [34, 10]),
      upF2: await line(page, [21, 10], [34, 10], 1),
    };
    console.log(`O0 ${commit}`, JSON.stringify(rows));
    const numbered = await page.evaluate(() => window.sfm.getLevel()!.floors.some((f) => f.cells.some((c) => (c as { stairs?: number }).stairs)));
    expect(numbered, 'old builds have no stair numbers').toBe(false);
    const b = await page.evaluate(() => window.sfm.backupFile());
    mkdirSync(OLD, { recursive: true });
    writeFileSync(resolve(OLD, `old-stairs-${commit}.sfm`), Buffer.from(b.base64, 'base64'));
    writeFileSync(resolve(OLD, `old-stairs-${commit}.json`), JSON.stringify(rows));
  });
}

for (const commit of ['f0b6f5e', '33b3647']) {
  test(`O1 the ${commit} project in this build: Import project, stairs found, removed by hand from both floors, undo; new stairs beside old ones`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    const sfmFile = resolve(OLD, `old-stairs-${commit}.sfm`);
    test.skip(!existsSync(sfmFile), 'run O0 first');
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.getByTestId('import-input').setInputFiles(sfmFile);
    await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => window.sfm.setView({ zoom: 18, x: 20, y: 20 }));
    const r6 = await line(page, [4, 6], [13, 6]);
    const r7 = await line(page, [4, 7], [13, 7]);
    const rx = await line(page, [3, 15], [15, 15]);
    const cy = await line(page, [9, 10], [9, 22]);
    const up = await line(page, [21, 10], [34, 10]);
    const upF2 = await line(page, [21, 10], [34, 10], 1);
    console.log(`O1 ${commit} opened`, JSON.stringify({ r6, r7, rx, cy, up, upF2 }));
    console.log(`O1 ${commit} problems`, JSON.stringify(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info').map((p) => `${p.id}: ${p.message}`))));
    const snap = () => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => f.cells)));
    const opened = await snap();
    // side by side (old: one wide staircase by shape)
    await page.keyboard.press('v');
    await clickCell(page, 8, 6);
    console.log(`O1 ${commit} side-by-side summary`, await page.getByTestId('stairs-summary').innerText().catch(() => '(none)'));
    await menuPick(page, 8, 6, /^Remove stairs$/);
    const s6 = await line(page, [4, 6], [13, 6]);
    const s7 = await line(page, [4, 7], [13, 7]);
    console.log(`O1 ${commit} side-by-side removed`, JSON.stringify({ s6, s7 }));
    expect([...s6, ...s7]).not.toContain('empty');
    await page.keyboard.press('Control+z');
    expect(await snap()).toBe(opened);
    // crossing: remove the south ones
    await menuPick(page, 9, 12, /^Remove stairs$/);
    const x1 = await line(page, [3, 15], [15, 15]);
    console.log(`O1 ${commit} crossing, south removed`, JSON.stringify(x1));
    await page.keyboard.press('Control+z');
    // up to Floor 2: from Floor 2 by the menu, then from the Ground floor with the Erase tool
    await page.getByTestId('floor-1').click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${SHOTS}/o1-${commit}-floor2.png` });
    await menuPick(page, 27, 10, /^Remove stairs \(from Ground floor\)$/);
    const g = await line(page, [21, 10], [34, 10]);
    const g2 = await line(page, [21, 10], [34, 10], 1);
    console.log(`O1 ${commit} to Floor 2 removed from above`, JSON.stringify({ g, g2 }));
    expect(g.every((h) => h === 0)).toBe(true);
    expect(g2).not.toContain('hole');
    await page.keyboard.press('Control+z');
    expect(await snap()).toBe(opened);
    await page.getByTestId('floor-0').click();
    await page.keyboard.press('e');
    await clickCell(page, 27, 10);
    expect((await line(page, [21, 10], [34, 10])).every((h) => h === 0)).toBe(true);
    await page.keyboard.press('Control+z');
    // New stairs built right beside the old side-by-side pair (row 8): remove the new ones; the old ones stay?
    await drag(page, 's', [5, 8], [12, 8]);
    const n8 = await line(page, [4, 8], [13, 8]);
    await menuPick(page, 8, 8, /^Remove stairs$/);
    const after = { r6: await line(page, [4, 6], [13, 6]), r7: await line(page, [4, 7], [13, 7]), r8: await line(page, [4, 8], [13, 8]) };
    console.log(`O1 ${commit} new beside old`, JSON.stringify({ n8, after }));
    expect({ r6: after.r6, r7: after.r7 }, 'removing the new stairs leaves the old ones').toEqual({ r6, r7 });
    expect(errors).toEqual([]);
  });
}

test('O2 copy a staircase and paste it right beside the original: two staircases, removed one at a time', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Paste stairs');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.setView({ zoom: 22, x: 20, y: 20 }));
  await drag(page, 'r', [2, 2], [30, 20]);
  await drag(page, 's', [5, 6], [12, 6]);
  const orig = await line(page, [4, 6], [13, 6]);
  await page.keyboard.press('v');
  await clickCell(page, 8, 6);
  await page.getByTestId('map-canvas').focus();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  // paste one row down: the paste follows the mouse; click where the copy's first cell should go
  await clickCell(page, 6, 7);
  await page.keyboard.press('Escape');
  const r7 = await line(page, [4, 7], [13, 7]);
  console.log('O2 pasted', JSON.stringify({ orig, r7 }), JSON.stringify(await page.evaluate(() => [6, 7].map((y) => window.sfm.getCell(8, y)))));
  await menuPick(page, 8, 7, /^Remove stairs$/);
  const a6 = await line(page, [4, 6], [13, 6]);
  const a7 = await line(page, [4, 7], [13, 7]);
  console.log('O2 after removing the pasted ones', JSON.stringify({ a6, a7 }));
  expect(a6, 'the original stays').toEqual(orig);
  expect(errors).toEqual([]);
});

test('O3 before the change (f0b6f5e app): offset side-by-side stairs and crossing stairs, removed by the menu', async ({ page }) => {
  test.setTimeout(240_000);
  const file = resolve(OLD, 'app-f0b6f5e.html');
  test.skip(!existsSync(file), 'old app not extracted');
  await page.goto(pathToFileURL(file).href, { timeout: 180_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
  await page.evaluate(async () => {
    await window.sfm.newProject('Offset old', 'empty');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.setView({ zoom: 22, x: 20, y: 20 }));
  await drag(page, 'r', [2, 2], [30, 20]);
  await drag(page, 's', [5, 6], [12, 6]);
  await drag(page, 's', [6, 7], [13, 7]);
  const r6 = await line(page, [4, 6], [14, 6]);
  const r7 = await line(page, [4, 7], [14, 7]);
  await menuPick(page, 9, 7, /^Remove stairs$/);
  const a6 = await line(page, [4, 6], [14, 6]);
  const a7 = await line(page, [4, 7], [14, 7]);
  await page.keyboard.press('Control+z');
  await menuPick(page, 9, 6, /^Remove stairs$/);
  const b6 = await line(page, [4, 6], [14, 6]);
  const b7 = await line(page, [4, 7], [14, 7]);
  console.log('O3 f0b6f5e offset', JSON.stringify({ r6, r7, a6, a7, b6, b7 }));
});
