/**
 * Critic 5 (editor) probes: stairs between rooms at different heights, built the owner's way (Room tool,
 * Corridor tool, Stairs tool, all with the mouse), dragged uphill and downhill in all four directions.
 * Script calls only read the map (getLevel, getCell, problems) or set the view.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors, newProject } from './helpers';

const SHOTS = '.agents/critic5-editor/shots';

async function fresh(page: Page, name: string, zoom = 16) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, 'empty');
  await page.evaluate((z) => window.sfm.setView({ zoom: z, x: 20, y: 20 }), zoom);
}

async function drag(page: Page, key: string, from: [number, number], to: [number, number], shot?: string) {
  await page.keyboard.press(key);
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  if (shot) await page.screenshot({ path: `${SHOTS}/${shot}` });
  await page.mouse.up();
}

/** A room by hand: the Room tool, with the floor height typed in its options first. */
async function room(page: Page, from: [number, number], to: [number, number], floorHeight = 0) {
  await page.keyboard.press('r');
  const box = page.getByTestId('opt-room-floor').locator('input');
  await box.fill(String(floorHeight));
  await box.press('Enter');
  await drag(page, 'r', from, to);
}

/** Heights along a line (row y from x0 to x1, or column x from y0 to y1); words for what is not plain floor. */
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
        out.push(c.kind !== 'floor' ? c.kind : c.floor === 'open' ? 'hole' : c.door ? 'door' : c.window ? 'window' : c.lift ? 'lift' : c.floorHeight);
      }
      return out;
    },
    [a, b, f] as const,
  );
}

/** The newest toast's words ('' when there is none). */
const toasts = (page: Page) =>
  page.evaluate(() => {
    const all = document.querySelectorAll('[data-testid="toasts"] .toast');
    return all.length ? (all[all.length - 1] as HTMLElement).innerText : '';
  });

/**
 * Four layouts: a low room and a high room (floor height 4) joined by a corridor, the high room east, west, south
 * or north of the low one. In each, stairs are dragged from the low room's side up into the high room (uphill), then
 * undone and dragged from the high room back down the corridor (downhill). Both should give stairs in the corridor
 * and leave the high room as it was.
 */
const LAYOUTS = [
  { name: 'high room east', low: [[2, 2], [12, 12]], high: [[24, 2], [34, 12]], corr: [[10, 7], [26, 7]], up: [[13, 7], [25, 7]], dn: [[25, 7], [13, 7]] },
  { name: 'high room west', low: [[24, 2], [34, 12]], high: [[2, 2], [12, 12]], corr: [[26, 7], [10, 7]], up: [[23, 7], [11, 7]], dn: [[11, 7], [23, 7]] },
  { name: 'high room south', low: [[2, 2], [12, 12]], high: [[2, 24], [12, 34]], corr: [[7, 10], [7, 26]], up: [[7, 13], [7, 25]], dn: [[7, 25], [7, 13]] },
  { name: 'high room north', low: [[2, 24], [12, 34]], high: [[2, 2], [12, 12]], corr: [[7, 26], [7, 10]], up: [[7, 23], [7, 11]], dn: [[7, 11], [7, 23]] },
] as const;

for (const L of LAYOUTS) {
  test(`D ${L.name}: uphill and downhill drags both give stairs in the corridor, the high room untouched`, async ({ page }) => {
    const errors = collectErrors(page);
    await fresh(page, `Dirs ${L.name}`);
    await room(page, L.low[0] as [number, number], L.low[1] as [number, number], 0);
    await room(page, L.high[0] as [number, number], L.high[1] as [number, number], 4);
    await drag(page, 'h', L.corr[0] as [number, number], L.corr[1] as [number, number]);
    // The whole line from the low room's middle to the high room's middle.
    const lowMid: [number, number] = [(L.low[0][0] + L.low[1][0]) / 2, (L.low[0][1] + L.low[1][1]) / 2];
    const highMid: [number, number] = [(L.high[0][0] + L.high[1][0]) / 2, (L.high[0][1] + L.high[1][1]) / 2];
    const ax: [number, number] = L.corr[0][1] === L.corr[1][1] ? [lowMid[0], L.corr[0][1]] : [L.corr[0][0], lowMid[1]];
    const bx: [number, number] = L.corr[0][1] === L.corr[1][1] ? [highMid[0], L.corr[0][1]] : [L.corr[0][0], highMid[1]];
    const before = await line(page, ax, bx);
    console.log(L.name, 'before', JSON.stringify(before));
    const slug = L.name.replace(/ /g, '-');
    await drag(page, 's', L.up[0] as [number, number], L.up[1] as [number, number], `d-${slug}-uphill-preview.png`);
    const up = await line(page, ax, bx);
    const upToast = await toasts(page);
    await page.keyboard.press('Control+z');
    expect(await line(page, ax, bx)).toEqual(before);
    await drag(page, 's', L.dn[0] as [number, number], L.dn[1] as [number, number], `d-${slug}-downhill-preview.png`);
    const dn = await line(page, ax, bx);
    const dnToast = await toasts(page);
    console.log(L.name, 'up', JSON.stringify(up), JSON.stringify(upToast));
    console.log(L.name, 'down', JSON.stringify(dn), JSON.stringify(dnToast));
    const highPart = (r: (number | string)[]) => r.slice(r.length - 4);
    const stairs = (r: (number | string)[]) => r.filter((h) => typeof h === 'number' && h > 0 && h < 4).length;
    expect({ highUntouched: highPart(up).every((h) => h === 4), stairs: stairs(up) >= 2, short: /Too short/.test(upToast) }, 'uphill').toEqual({
      highUntouched: true,
      stairs: true,
      short: false,
    });
    expect({ highUntouched: highPart(dn).every((h) => h === 4), stairs: stairs(dn) >= 2, short: /Too short/.test(dnToast) }, 'downhill').toEqual({
      highUntouched: true,
      stairs: true,
      short: false,
    });
    // The two drags give stairs that climb the same way (the low room side lowest).
    const rises = (r: (number | string)[]) => r.every((h, i) => i === 0 || typeof h !== 'number' || typeof r[i - 1] !== 'number' || h >= (r[i - 1] as number));
    expect(rises(up), 'uphill climbs towards the high room').toBe(true);
    expect(rises(dn), 'downhill climbs towards the high room').toBe(true);
    expect(errors).toEqual([]);
  });
}

test('D short drags: too short downhill says "drag N further" and doing so works; too short uphill with room behind says "start further back" and that works; with a wall behind it says so', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fresh(page, 'Short drags');
  await room(page, [2, 2], [12, 12], 0);
  await room(page, [24, 2], [34, 12], 4);
  await drag(page, 'h', [10, 7], [26, 7]);
  const before = await line(page, [7, 7], [29, 7]);
  console.log('short before', JSON.stringify(before));
  // Downhill, from the high room's first cell, one cell only.
  await drag(page, 's', [25, 7], [24, 7], 'd-short-downhill-preview.png');
  const t1 = await toasts(page);
  console.log('short downhill toast', JSON.stringify(t1));
  const m = /drag (\d+) cells? further/.exec(t1);
  expect(m, 'the advice says how far to drag').not.toBeNull();
  // Follow the advice: drag that many cells further.
  await drag(page, 's', [25, 7], [24 - Number(m![1]), 7]);
  const r1 = await line(page, [7, 7], [29, 7]);
  console.log('short downhill after advice', JSON.stringify(r1));
  expect(r1.slice(-5).every((h) => h === 4), 'high room untouched').toBe(true);
  expect(r1.filter((h) => typeof h === 'number' && h > 0 && h < 4).length).toBeGreaterThanOrEqual(1);
  await page.keyboard.press('Control+z');
  expect(await line(page, [7, 7], [29, 7])).toEqual(before);

  // Uphill, from the doorway (x 24) one cell into the high room: start further back (the corridor is free behind).
  await drag(page, 's', [24, 7], [25, 7], 'd-short-uphill-preview.png');
  const t2 = await toasts(page);
  console.log('short uphill toast', JSON.stringify(t2));
  const m2 = /start (\d+) cells? further back/.exec(t2);
  expect(m2, 'the advice says to start further back').not.toBeNull();
  await drag(page, 's', [24 - Number(m2![1]), 7], [25, 7]);
  const r2 = await line(page, [7, 7], [29, 7]);
  console.log('short uphill after advice', JSON.stringify(r2));
  expect(r2.slice(-5).every((h) => h === 4)).toBe(true);
  expect(r2.filter((h) => typeof h === 'number' && h > 0 && h < 4).length).toBeGreaterThanOrEqual(1);

  // A platform raised by hand in the low room (Select a block, PgUp four times), right next to its west wall:
  // stairs from the wall-side cell onto it cannot start further back, and the message must not say to.
  await page.keyboard.press('v');
  const a = await cellPoint(page, 4, 4);
  const b = await cellPoint(page, 6, 10);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  await page.getByTestId('map-canvas').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageUp');
  const plat = await line(page, [3, 7], [7, 7]);
  console.log('platform', JSON.stringify(plat));
  expect(plat).toEqual([0, 4, 4, 4, 0]);
  await drag(page, 's', [3, 7], [4, 7], 'd-short-wall-behind-preview.png');
  const t3 = await toasts(page);
  console.log('short wall-behind toast', JSON.stringify(t3));
  expect(t3).toMatch(/Too short/);
  expect(t3).not.toMatch(/further back/);
  // And the other way: from the platform down to the wall-side cell, the advice to drag further cannot be followed
  // either (the wall is there): it should not be given.
  await drag(page, 's', [4, 7], [3, 7], 'd-short-wall-behind-downhill-preview.png');
  const t4 = await toasts(page);
  console.log('short wall-behind downhill toast', JSON.stringify(t4));
  expect(t4).toMatch(/Too short/);
  // Follow it: one cell further is the wall.
  const before4 = await line(page, [2, 7], [7, 7]);
  await drag(page, 's', [4, 7], [2, 7], 'd-short-wall-behind-follow-preview.png');
  const t5 = await toasts(page);
  const after4 = await line(page, [2, 7], [7, 7]);
  console.log('short wall-behind follow', JSON.stringify({ before4, after4, t5 }));
  expect(t4, 'no advice that runs into the wall').not.toMatch(/drag \d+ cells? further/);
  expect(errors).toEqual([]);
});
