/**
 * Critic 5 (editor) probes, EDT-42: a door, a window or a lift in the way of stairs, all made by hand (Room tool,
 * Door tool, Window tool, Select + the Lift switch); following the window message's advice; stairs beside a lift
 * and into water. Script calls only read the map or the game, set the view, or move the player in Playtest.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors, newProject } from './helpers';

const SHOTS = '.agents/critic5-editor/shots';

async function fresh(page: Page, name: string, zoom = 24) {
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
        const what = c.door ? 'door' : c.window ? 'window' : c.lift ? 'lift' : c.water ? 'water' : '';
        out.push(c.kind !== 'floor' ? c.kind : c.floor === 'open' ? 'hole' : what ? `${what}${c.floorHeight}` : c.floorHeight);
      }
      return out;
    },
    [a, b, f] as const,
  );
}

const lastToast = (page: Page) =>
  page.evaluate(() => {
    const all = document.querySelectorAll('[data-testid="toasts"] .toast');
    return all.length ? (all[all.length - 1] as HTMLElement).innerText : '';
  });
const problems = (page: Page) => page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info').map((p) => `${p.severity}:${p.id}: ${p.message}`));

async function menuPick(page: Page, x: number, y: number, name: RegExp) {
  await clickCell(page, x, y, { button: 'right' });
  const item = page.locator('.context-menu').getByRole('menuitem', { name });
  await expect(item).toBeVisible();
  await item.click();
}

async function walk(page: Page, from: [number, number, number], angle: number, secs: number) {
  return page.evaluate(
    ([from, angle, secs]) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(from[0] + 0.5, from[1] + 0.5, from[2]);
      p.face(angle);
      const s = p.simulate({ forward: 1 }, secs);
      return { x: +s.x.toFixed(2), y: +s.y.toFixed(2), z: +s.z.toFixed(2), floor: s.floor };
    },
    [from, angle, secs] as const,
  );
}

async function play(page: Page) {
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
}
async function stop(page: Page) {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Two rooms side by side sharing the wall at x = 12 (Room tool twice), and the player start. */
async function twoRooms(page: Page) {
  await drag(page, 'r', [2, 2], [12, 14]);
  await drag(page, 'r', [12, 2], [24, 14]);
  await page.keyboard.press('p');
  await clickCell(page, 4, 4);
}

test('X1 stairs through a door: the door goes with a message; undo brings it back; the stairs are walked through', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Door in the way');
  await twoRooms(page);
  await page.keyboard.press('d');
  await clickCell(page, 12, 6);
  const before = await line(page, [6, 6], [18, 6]);
  console.log('X1 before', JSON.stringify(before));
  expect(before[6]).toMatch(/^door/);
  await drag(page, 's', [7, 6], [17, 6], 'x1-door-preview.png');
  const after = await line(page, [6, 6], [18, 6]);
  const said = await lastToast(page);
  console.log('X1 after', JSON.stringify(after), JSON.stringify(said));
  expect(said).toMatch(/door/i);
  expect(after.some((h) => typeof h === 'string' && h.startsWith('door'))).toBe(false);
  await play(page);
  const w = await walk(page, [6, 6, 0], 0, 6);
  console.log('X1 walk', JSON.stringify(w));
  await stop(page);
  expect(w.x, 'walked through where the door was').toBeGreaterThan(14);
  await page.keyboard.press('Control+z');
  expect(await line(page, [6, 6], [18, 6])).toEqual(before);
  await page.keyboard.press('Control+y');
  expect(await line(page, [6, 6], [18, 6])).toEqual(after);
  expect(errors).toEqual([]);
});

test('X2 stairs across a window: the window stays with a message; following the advice (Door tool on the window) gives stairs the player can climb', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Window in the way');
  await twoRooms(page);
  await page.keyboard.press('w');
  await clickCell(page, 12, 9);
  const before = await line(page, [6, 9], [18, 9]);
  console.log('X2 before', JSON.stringify(before));
  expect(before[6]).toMatch(/^window/);
  await drag(page, 's', [7, 9], [17, 9], 'x2-window-preview.png');
  const after = await line(page, [6, 9], [18, 9]);
  const said = await lastToast(page);
  console.log('X2 after', JSON.stringify(after), JSON.stringify(said));
  expect(said).toMatch(/window/i);
  // Follow the advice: the Door tool on the window.
  await page.keyboard.press('d');
  await clickCell(page, 12, 9);
  const door = await line(page, [6, 9], [18, 9]);
  console.log('X2 after Door tool on the window', JSON.stringify(door), JSON.stringify(await lastToast(page)));
  console.log('X2 problems', JSON.stringify(await problems(page)));
  await page.screenshot({ path: `${SHOTS}/x2-window-made-door.png` });
  console.log('X2 door cell', JSON.stringify(await page.evaluate(() => window.sfm.getCell(12, 9))), 'neighbours', JSON.stringify(await page.evaluate(() => [window.sfm.getCell(11, 9), window.sfm.getCell(13, 9)].map((c) => [c!.floorHeight, c!.ceilingHeight]))));
  await play(page);
  const w0 = await walk(page, [6, 9, 0], 0, 8);
  // open the door (E, facing it) and walk on
  const w = await page.evaluate(() => {
    const p = window.sfm.play;
    p.face(0);
    p.simulate({ use: true }, 0.2);
    p.simulate({}, 2);
    const s = p.simulate({ forward: 1 }, 6);
    return { x: +s.x.toFixed(2), y: +s.y.toFixed(2), z: +s.z.toFixed(2), floor: s.floor };
  });
  console.log('X2 walk after advice', JSON.stringify({ w0, w }));
  await page.screenshot({ path: `${SHOTS}/x2-play-at-the-door.png` });
  await stop(page);
  expect(w.x, 'after the advice, the stairs lead through to the other room').toBeGreaterThan(14);
  expect(errors).toEqual([]);
});

test('X3 stairs over a lift (made with Select + Lift): the lift goes with a message, undo brings it back; stairs beside a lift leave it alone and Remove stairs too', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Lift in the way');
  await twoRooms(page);
  // a lift: select two cells, switch Lift on
  await drag(page, 'v', [8, 11], [9, 11]);
  await page.getByTestId('prop-lift').check({ force: true });
  const before = await line(page, [4, 11], [12, 11]);
  console.log('X3 before', JSON.stringify(before));
  expect(before.filter((h) => typeof h === 'string' && h.startsWith('lift')).length).toBe(2);
  await drag(page, 's', [5, 11], [11, 11], 'x3-lift-preview.png');
  const after = await line(page, [4, 11], [12, 11]);
  const said = await lastToast(page);
  console.log('X3 after', JSON.stringify(after), JSON.stringify(said));
  expect(said).toMatch(/lift/i);
  expect(after.some((h) => typeof h === 'string' && h.startsWith('lift'))).toBe(false);
  await page.keyboard.press('Control+z');
  expect(await line(page, [4, 11], [12, 11])).toEqual(before);
  // stairs in the row next to the lift, the same way
  await drag(page, 's', [5, 12], [11, 12]);
  const beside = await line(page, [4, 12], [12, 12]);
  console.log('X3 beside', JSON.stringify(beside), JSON.stringify(await line(page, [4, 11], [12, 11])));
  expect(await line(page, [4, 11], [12, 11]), 'the lift row is untouched').toEqual(before);
  await page.keyboard.press('v');
  await clickCell(page, 7, 12);
  const summary = await page.getByTestId('stairs-summary').innerText();
  console.log('X3 summary', summary);
  await menuPick(page, 7, 12, /^Remove stairs$/);
  expect(await line(page, [4, 11], [12, 11]), 'Remove stairs leaves the lift').toEqual(before);
  expect((await line(page, [4, 12], [12, 12])).filter((h) => typeof h === 'number' && h > 0)).toEqual([]);
  expect(errors).toEqual([]);
});

test('X4 stairs down into a pool and stairs beside water: built, removed, the water kept', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Water');
  await drag(page, 'r', [2, 2], [24, 14]);
  await page.keyboard.press('p');
  await clickCell(page, 4, 4);
  // a pool: select a block, Water: Shallow
  await drag(page, 'v', [14, 5], [20, 10]);
  await page.getByTestId('prop-water-kind').getByRole('radio', { name: 'Shallow', exact: true }).first().click();
  const pool = await line(page, [10, 7], [22, 7]);
  console.log('X4 pool', JSON.stringify(pool));
  // stairs along the pool's north edge (beside it), and stairs ending at the pool
  await drag(page, 's', [6, 4], [13, 4], 'x4-beside-water-preview.png');
  await drag(page, 's', [6, 7], [13, 7], 'x4-into-water-preview.png');
  const r4 = await line(page, [5, 4], [22, 4]);
  const r7 = await line(page, [5, 7], [22, 7]);
  console.log('X4 built', JSON.stringify({ r4, r7 }), JSON.stringify(await lastToast(page)));
  console.log('X4 problems', JSON.stringify(await problems(page)));
  await menuPick(page, 9, 4, /^Remove stairs$/);
  await menuPick(page, 12, 7, /^Remove stairs$/);
  const a4 = await line(page, [5, 4], [22, 4]);
  const a7 = await line(page, [5, 7], [22, 7]);
  console.log('X4 removed', JSON.stringify({ a4, a7 }));
  expect(a7.slice(9), 'the pool is as it was').toEqual(pool.slice(4));
  expect(a4.filter((h) => typeof h === 'number' && h > 0)).toEqual([]);
  expect(errors).toEqual([]);
});

test('X5 a window between a low room and a high room: stairs across it keep it with a message; Door tool on it, then the map check and Playtest agree the high room is reached', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Window to a high room');
  await drag(page, 'r', [2, 2], [12, 14]);
  await page.keyboard.press('r');
  const box = page.getByTestId('opt-room-floor').locator('input');
  await box.fill('4');
  await box.press('Enter');
  await drag(page, 'r', [12, 2], [24, 14]);
  await page.keyboard.press('p');
  await clickCell(page, 4, 4);
  // a door elsewhere so the high room can be reached at all is NOT made: the stairs are the only way.
  await page.keyboard.press('w');
  await clickCell(page, 12, 9);
  const before = await line(page, [6, 9], [18, 9]);
  console.log('X5 before', JSON.stringify(before), JSON.stringify(await page.evaluate(() => window.sfm.getCell(12, 9))));
  await drag(page, 's', [8, 9], [14, 9], 'x5-window-high-preview.png');
  const after = await line(page, [6, 9], [18, 9]);
  console.log('X5 after', JSON.stringify(after), JSON.stringify(await lastToast(page)));
  console.log('X5 problems with the window', JSON.stringify(await problems(page)));
  await page.keyboard.press('d');
  await clickCell(page, 12, 9);
  const door = await line(page, [6, 9], [18, 9]);
  const probs = await problems(page);
  console.log('X5 after Door tool', JSON.stringify(door), JSON.stringify(await page.evaluate(() => window.sfm.getCell(12, 9))));
  console.log('X5 problems after Door tool', JSON.stringify(probs));
  await play(page);
  await walk(page, [6, 9, 0], 0, 4);
  const w = await page.evaluate(() => {
    const p = window.sfm.play;
    p.face(0);
    p.simulate({ use: true }, 0.2);
    p.simulate({}, 2);
    const s = p.simulate({ forward: 1 }, 6);
    return { x: +s.x.toFixed(2), y: +s.y.toFixed(2), z: +s.z.toFixed(2), floor: s.floor };
  });
  console.log('X5 walk', JSON.stringify(w));
  await stop(page);
  const reached = w.x > 14;
  const checkSaysUnreachable = probs.some((p) => /unreachable/.test(p));
  expect({ reached, checkSaysUnreachable }, 'map check and Playtest agree').toEqual({ reached: true, checkSaysUnreachable: false });
  expect(errors).toEqual([]);
});
