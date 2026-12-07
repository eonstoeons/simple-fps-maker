/**
 * Critic 5 (editor) probes: a 3-storey level built by hand (Room tool on each floor, the floor bar's "Above"
 * button and floor buttons), stairs to the floor above in all four directions, stacked, side by side and
 * crossing stairs, removed every way the owner can (menu from this floor and from above, Erase tool, Del,
 * right-click eraser), undone and redone; saved, reloaded; walked in Playtest. Script calls only read the
 * map or the game, set the view, or move the player in Playtest.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors, newProject } from './helpers';

const SHOTS = '.agents/critic5-editor/shots';

async function fresh(page: Page, name: string, zoom = 18) {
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

/** Ground floor, Floor 2 and Floor 3, each with one big room, all by hand. Ends on the Ground floor. */
async function threeStoreys(page: Page, storeys = 3) {
  await drag(page, 'r', [2, 2], [40, 30]);
  for (let i = 1; i < storeys; i++) {
    await page.getByTestId('floor-add-top').click();
    await expect(page.getByTestId(`floor-${i}`)).toHaveAttribute('aria-selected', 'true');
    await drag(page, 'r', [2, 2], [40, 30]);
  }
  await page.getByTestId('floor-0').click();
  await expect(page.getByTestId('floor-0')).toHaveAttribute('aria-selected', 'true');
}

async function onFloor(page: Page, i: number) {
  await page.getByTestId(`floor-${i}`).click();
  await expect(page.getByTestId(`floor-${i}`)).toHaveAttribute('aria-selected', 'true');
}

async function line(page: Page, a: [number, number], b: [number, number], f: number) {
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

/** Every floor's cells, to compare before and after (undo, redo). */
const snapshot = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => f.cells)));

const menuItems = async (page: Page, x: number, y: number) => {
  await clickCell(page, x, y, { button: 'right' });
  const items = await page.locator('.context-menu [role="menuitem"]').allInnerTexts();
  await page.keyboard.press('Escape');
  return items;
};

async function menuPick(page: Page, x: number, y: number, name: RegExp) {
  await clickCell(page, x, y, { button: 'right' });
  const item = page.locator('.context-menu').getByRole('menuitem', { name });
  await expect(item).toBeVisible();
  await item.click();
}

const problems = (page: Page) => page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info').map((p) => `${p.severity}:${p.id}: ${p.message}`));

/** Walk in Playtest from (x, y) on floor f facing `angle` for `secs` of game time. */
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

test('F1 three storeys by hand: stairs to the floor above in all four directions on the Ground floor, two more on Floor 2; map check; walked up and down in Playtest', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await fresh(page, 'Three storeys');
  await threeStoreys(page);
  // the player start, by hand
  await page.keyboard.press('p');
  await clickCell(page, 20, 15);
  // Ground floor: up to Floor 2 going east, west, south and north.
  const G = [
    { dir: 'E', from: [5, 5], to: [16, 5], angle: 0 },
    { dir: 'W', from: [36, 8], to: [25, 8], angle: 180 },
    { dir: 'S', from: [5, 10], to: [5, 21], angle: 90 },
    { dir: 'N', from: [36, 26], to: [36, 15], angle: 270 },
  ] as const;
  for (const s of G) await drag(page, 's', s.from as unknown as [number, number], s.to as unknown as [number, number], `f1-ground-${s.dir}-preview.png`);
  for (const s of G) {
    const g = await line(page, s.from as unknown as [number, number], s.to as unknown as [number, number], 0);
    const up = await line(page, s.from as unknown as [number, number], s.to as unknown as [number, number], 1);
    console.log('F1 ground', s.dir, JSON.stringify(g), 'floor2', JSON.stringify(up));
    expect(g, `${s.dir}: reaches Floor 2 (height 10)`).toContain(10);
    expect(up.filter((h) => h === 'hole').length, `${s.dir}: an opening over it`).toBeGreaterThanOrEqual(3);
  }
  // Floor 2: up to Floor 3 going west (in a free part) and south.
  await onFloor(page, 1);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${SHOTS}/f1-floor2-with-below.png` });
  const F2 = [
    { dir: 'W', from: [30, 20], to: [19, 20], angle: 180 },
    { dir: 'S', from: [12, 12], to: [12, 23], angle: 90 },
  ] as const;
  for (const s of F2) await drag(page, 's', s.from as unknown as [number, number], s.to as unknown as [number, number], `f1-floor2-${s.dir}-preview.png`);
  for (const s of F2) {
    const g = await line(page, s.from as unknown as [number, number], s.to as unknown as [number, number], 1);
    console.log('F1 floor2', s.dir, JSON.stringify(g), 'floor3', JSON.stringify(await line(page, s.from as unknown as [number, number], s.to as unknown as [number, number], 2)));
    expect(g, `${s.dir}: reaches Floor 3`).toContain(10);
  }
  const probs = await problems(page);
  console.log('F1 problems', JSON.stringify(probs));
  expect(probs).toEqual([]);
  await onFloor(page, 2);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${SHOTS}/f1-floor3-with-below.png` });

  // Playtest: walk up each staircase and back down.
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  const trips: Record<string, unknown> = {};
  for (const s of G) {
    const back = (s.angle + 180) % 360;
    const before: [number, number, number] = [s.from[0] - (s.dir === 'E' ? 1 : s.dir === 'W' ? -1 : 0), s.from[1] - (s.dir === 'S' ? 1 : s.dir === 'N' ? -1 : 0), 0];
    const up = await walk(page, before, s.angle, 5);
    const down = await walk(page, [Math.floor(up.x), Math.floor(up.y), up.floor], back, 5);
    trips[`G-${s.dir}`] = { up, down };
  }
  for (const s of F2) {
    const back = (s.angle + 180) % 360;
    const before: [number, number, number] = [s.from[0] - (s.dir === 'W' ? -1 : 0), s.from[1] - (s.dir === 'S' ? 1 : 0), 1];
    const up = await walk(page, before, s.angle, 5);
    const down = await walk(page, [Math.floor(up.x), Math.floor(up.y), up.floor], back, 5);
    trips[`F2-${s.dir}`] = { up, down };
  }
  console.log('F1 trips', JSON.stringify(trips));
  await page.evaluate(() => window.sfm.play.stop());
  for (const [k, t] of Object.entries(trips) as [string, { up: { floor: number }; down: { floor: number } }][]) {
    const base = k.startsWith('G') ? 0 : 1;
    expect({ k, upFloor: t.up.floor, downFloor: t.down.floor }).toEqual({ k, upFloor: base + 1, downFloor: base });
  }
  expect(errors).toEqual([]);
});

test('F2 stacked stairs (1->2 and 2->3 in the same cells): the menu on Floor 2 offers both, each removes the right one; undo and redo each; map check', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Stacked');
  await threeStoreys(page);
  await page.keyboard.press('p');
  await clickCell(page, 20, 15);
  await drag(page, 's', [5, 6], [16, 6]);
  await onFloor(page, 1);
  await drag(page, 's', [5, 6], [16, 6], 'f2-stacked-preview-on-floor2.png');
  const g0 = await line(page, [4, 6], [18, 6], 0);
  const g1 = await line(page, [4, 6], [18, 6], 1);
  const g2 = await line(page, [4, 6], [18, 6], 2);
  console.log('F2 stacked ground', JSON.stringify(g0), 'floor2', JSON.stringify(g1), 'floor3', JSON.stringify(g2));
  console.log('F2 stacked toasts', JSON.stringify(await page.getByTestId('toasts').innerText().catch(() => '')));
  console.log('F2 stacked problems', JSON.stringify(await problems(page)));
  await page.screenshot({ path: `${SHOTS}/f2-stacked-floor2.png` });
  const built = await snapshot(page);
  const items = await menuItems(page, 10, 6);
  console.log('F2 stacked menu on Floor 2', JSON.stringify(items));
  expect(items.filter((l) => /^Remove stairs/.test(l))).toEqual(['Remove stairs (this floor)', 'Remove stairs (from Ground floor)']);
  // Remove the ones from the Ground floor: Floor 2's stay.
  await menuPick(page, 10, 6, /^Remove stairs \(from Ground floor\)$/);
  const a0 = await line(page, [4, 6], [18, 6], 0);
  const a1 = await line(page, [4, 6], [18, 6], 1);
  console.log('F2 after removing ground stairs', JSON.stringify(a0), JSON.stringify(a1));
  expect(a0.every((h) => h === 0)).toBe(true);
  expect(a1).toEqual(g1);
  await page.keyboard.press('Control+z');
  expect(await snapshot(page)).toBe(built);
  await page.keyboard.press('Control+y');
  expect(await line(page, [4, 6], [18, 6], 0)).toEqual(a0);
  await page.keyboard.press('Control+z');
  // Remove the ones on Floor 2: the Ground floor's stay, and they still come up into Floor 2.
  await menuPick(page, 10, 6, /^Remove stairs \(this floor\)$/);
  const b0 = await line(page, [4, 6], [18, 6], 0);
  const b1 = await line(page, [4, 6], [18, 6], 1);
  console.log('F2 after removing floor-2 stairs', JSON.stringify(b0), JSON.stringify(b1));
  console.log('F2 problems after removing floor-2 stairs', JSON.stringify(await problems(page)));
  await page.screenshot({ path: `${SHOTS}/f2-stacked-floor2-removed.png` });
  expect(b0).toEqual(g0);
  expect(b1.some((h) => typeof h === 'number' && h > 0)).toBe(false);
  await page.keyboard.press('Control+z');
  expect(await snapshot(page)).toBe(built);
  expect(errors).toEqual([]);
});

test('F3 removal every way from both floors, each one undo step and redo: menu, menu from above, Erase tool, Del, right-click eraser on Floor 2', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Removal');
  await threeStoreys(page, 2);
  await page.keyboard.press('p');
  await clickCell(page, 20, 15);
  await drag(page, 's', [5, 8], [16, 8]);
  const built = await snapshot(page);
  const flatG = async () => (await line(page, [4, 8], [18, 8], 0)).every((h) => h === 0);
  const closed = async () => !(await line(page, [4, 8], [18, 8], 1)).includes('hole');
  const check = async (how: string) => {
    const r = { how, groundFlat: await flatG(), openingClosed: await closed(), empty: (await line(page, [4, 8], [18, 8], 1)).includes('empty') };
    await page.keyboard.press('Control+z');
    const undone = (await snapshot(page)) === built;
    await page.keyboard.press('Control+y');
    const redone = { groundFlat: await flatG(), openingClosed: await closed() };
    await page.keyboard.press('Control+z');
    const undone2 = (await snapshot(page)) === built;
    console.log('F3', JSON.stringify({ ...r, undone, redone, undone2 }));
    return { ...r, undone, redone, undone2 };
  };
  const want = (how: string) => ({ how, groundFlat: true, openingClosed: true, empty: false, undone: true, redone: { groundFlat: true, openingClosed: true }, undone2: true });
  // 1. Ground floor, right-click menu
  await menuPick(page, 10, 8, /^Remove stairs$/);
  expect(await check('menu on ground')).toEqual(want('menu on ground'));
  // 2. Floor 2, right-click menu on the opening
  await onFloor(page, 1);
  await menuPick(page, 10, 8, /^Remove stairs \(from Ground floor\)$/);
  expect(await check('menu from floor 2')).toEqual(want('menu from floor 2'));
  // 3. Floor 2, right-click eraser on the opening
  await page.getByTestId('right-erase').click();
  await clickCell(page, 10, 8, { button: 'right' });
  expect(await check('right-click eraser on floor 2')).toEqual(want('right-click eraser on floor 2'));
  await page.getByTestId('right-erase').click();
  // 4. Floor 2, Erase tool click on the opening
  await page.keyboard.press('e');
  await clickCell(page, 10, 8);
  const eraseUp = await check('Erase tool on floor 2 opening');
  // 5. Floor 2, Select the opening + Del
  await page.keyboard.press('v');
  await clickCell(page, 10, 8);
  await page.getByTestId('map-canvas').focus();
  await page.keyboard.press('Delete');
  const delUp = await check('Select + Del on floor 2 opening');
  // 6. Ground floor: Erase tool, then Select + Del
  await onFloor(page, 0);
  await page.keyboard.press('e');
  await clickCell(page, 10, 8);
  expect(await check('Erase tool on ground')).toEqual(want('Erase tool on ground'));
  await page.keyboard.press('v');
  await clickCell(page, 10, 8);
  await expect(page.getByTestId('stairs-summary')).toContainText('Stairs:');
  await page.getByTestId('map-canvas').focus();
  await page.keyboard.press('Delete');
  expect(await check('Select + Del on ground')).toEqual(want('Select + Del on ground'));
  // 7. Properties' Remove stairs button
  await clickCell(page, 10, 8);
  await page.getByTestId('stairs-remove').click();
  expect(await check('Properties button')).toEqual(want('Properties button'));
  console.log('F3 floor-2 Erase tool', JSON.stringify(eraseUp), 'floor-2 Del', JSON.stringify(delUp));
  expect(eraseUp).toEqual(want('Erase tool on floor 2 opening'));
  expect(delUp).toEqual(want('Select + Del on floor 2 opening'));
  expect(errors).toEqual([]);
});

test('F4 side-by-side and crossing stairs by hand: removed one at a time, the other kept whole; still apart after save and reload', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Side by side');
  await drag(page, 'r', [2, 2], [30, 24]);
  await page.keyboard.press('p');
  await clickCell(page, 25, 20);
  // two staircases next to each other, both going east
  await drag(page, 's', [5, 6], [12, 6]);
  await drag(page, 's', [5, 7], [12, 7]);
  // two crossing: one east along y 15, one south along x 9
  await drag(page, 's', [4, 15], [14, 15]);
  await drag(page, 's', [9, 11], [9, 21], 'f4-crossing-preview.png');
  const r6 = await line(page, [4, 6], [13, 6], 0);
  const r7 = await line(page, [4, 7], [13, 7], 0);
  const rx = await line(page, [3, 15], [15, 15], 0);
  const cy = await line(page, [9, 10], [9, 22], 0);
  console.log('F4 built', JSON.stringify({ r6, r7, rx, cy }));
  await page.screenshot({ path: `${SHOTS}/f4-built.png` });
  // the Select tool on one: its summary
  await page.keyboard.press('v');
  await clickCell(page, 8, 6);
  console.log('F4 summary', await page.getByTestId('stairs-summary').innerText());
  await menuPick(page, 8, 6, /^Remove stairs$/);
  expect(await line(page, [4, 7], [13, 7], 0), 'the neighbour stays').toEqual(r7);
  expect((await line(page, [4, 6], [13, 6], 0)).every((h) => h === 0)).toBe(true);
  await page.keyboard.press('Control+z');
  await menuPick(page, 9, 13, /^Remove stairs$/);
  const rxAfter = await line(page, [3, 15], [15, 15], 0);
  const cyAfter = await line(page, [9, 10], [9, 22], 0);
  console.log('F4 crossing after removing the south ones', JSON.stringify({ rxAfter, cyAfter }));
  console.log('F4 crossing problems', JSON.stringify(await problems(page)));
  await page.screenshot({ path: `${SHOTS}/f4-crossing-after-removing-south.png` });
  // Walk up the east staircase in Playtest: a pit in it?
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  const climb = await walk(page, [3, 15, 0], 0, 6);
  const back = await walk(page, [Math.floor(climb.x), 15, 0], 180, 6);
  console.log('F4 crossing walk east', JSON.stringify({ climb, back }));
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.keyboard.press('Control+z');
  const crossingKept = JSON.stringify(rxAfter) === JSON.stringify(rx);
  // the other order: remove the east ones, the south ones stay
  await menuPick(page, 6, 15, /^Remove stairs$/);
  const cyAfter2 = await line(page, [9, 10], [9, 22], 0);
  console.log('F4 crossing after removing the east ones', JSON.stringify(cyAfter2));
  const otherKept = JSON.stringify(cyAfter2) === JSON.stringify(cy);
  await page.keyboard.press('Control+z');
  // Save, reload, open: the two side by side are still two
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await page.reload();
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  if (await page.getByTestId('home').isVisible()) await page.getByRole('button', { name: 'Open Side by side' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.setView({ zoom: 18, x: 20, y: 20 }));
  expect(await line(page, [4, 6], [13, 6], 0)).toEqual(r6);
  await menuPick(page, 8, 7, /^Remove stairs$/);
  expect(await line(page, [4, 6], [13, 6], 0), 'after reload the neighbour stays').toEqual(r6);
  expect((await line(page, [4, 7], [13, 7], 0)).every((h) => h === 0)).toBe(true);
  expect(errors).toEqual([]);
  expect({ crossingKept, otherKept }, 'removing either crossing staircase leaves the other whole').toEqual({ crossingKept: true, otherKept: true });
});

test('F5 stacked stairs in play: with 2->3 stairs built right over the 1->2 ones, can the player still climb the 1->2 ones? and after removing the upper ones?', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Stacked play');
  await threeStoreys(page);
  await page.keyboard.press('p');
  await clickCell(page, 20, 15);
  await drag(page, 's', [5, 6], [16, 6]);
  const single = await problems(page);
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  const alone = await walk(page, [4, 6, 0], 0, 6);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  await onFloor(page, 1);
  await drag(page, 's', [5, 6], [16, 6]);
  const stackedProblems = await problems(page);
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  const stacked = await walk(page, [4, 6, 0], 0, 6);
  const upper = await walk(page, [4, 6, 1], 0, 6);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  await menuPick(page, 10, 6, /^Remove stairs \(this floor\)$/);
  const removedProblems = await problems(page);
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  const after = await walk(page, [4, 6, 0], 0, 6);
  await page.evaluate(() => window.sfm.play.stop());
  console.log('F5', JSON.stringify({ single, alone, stackedProblems, stacked, upper, removedProblems, after }));
  await page.screenshot({ path: `${SHOTS}/f5-after-removing-upper.png` });
  expect(alone.floor, 'the 1->2 stairs alone reach Floor 2').toBe(1);
  // Either the stacked lower stairs still work, or the map check says they are blocked.
  expect(stacked.floor === 1 || stackedProblems.length > 0, 'stacked: lower stairs climbable, or a warning').toBe(true);
  expect(after.floor === 1 || removedProblems.some((p) => /stairs|Floor 2/.test(p)), 'after removing the upper ones: lower stairs climbable, or a warning').toBe(true);
  expect(errors).toEqual([]);
});
