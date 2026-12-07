/**
 * Critic 5 (editor), held-out tests for EDT-37 (round 2), EDT-39..45. Written by the critic, not the builders.
 * Each says what the owner should get, done the owner's way: rooms, floors, stairs, doors, windows, lifts, exits
 * and objects made with the mouse (tools, floor bar, library drag and drop), removed by right-click, the Erase tool
 * and Del, undone with Ctrl+Z. Script calls only read the map or the game, set the view, or move the player in a
 * Playtest. Tests marked FAILS failed on the build judged on 2026-12-07 06:02 (see the critic 5 report).
 */
import { expect, test, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cellPoint, clickCell, collectErrors, dragCells, newProject, openTab } from './helpers';

const OLD_SFM = fileURLToPath(new URL('../../.agents/critic5-editor/old/old-stairs-33b3647.sfm', import.meta.url));

async function fresh(page: Page, name: string, zoom = 18) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, 'empty');
  await page.evaluate((z) => window.sfm.setView({ zoom: z, x: 20, y: 20 }), zoom);
}

async function drag(page: Page, key: string | null, from: [number, number], to: [number, number]) {
  if (key) await page.keyboard.press(key);
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.mouse.up();
}

/** The Room tool with its Floor height option typed in first. */
async function room(page: Page, from: [number, number], to: [number, number], floorHeight = 0) {
  await page.keyboard.press('r');
  const box = page.getByTestId('opt-room-floor').locator('input');
  await box.fill(String(floorHeight));
  await box.press('Enter');
  await drag(page, 'r', from, to);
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
        const what = c.door ? 'door' : c.window ? 'window' : c.lift ? 'lift' : '';
        out.push(c.kind !== 'floor' ? c.kind : c.floor === 'open' ? 'hole' : what ? `${what}${c.floorHeight}` : c.floorHeight);
      }
      return out;
    },
    [a, b, f] as const,
  );
}

const snapshot = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => f.cells)));
const lastToast = (page: Page) =>
  page.evaluate(() => {
    const all = document.querySelectorAll('[data-testid="toasts"] .toast');
    return all.length ? (all[all.length - 1] as HTMLElement).innerText : '';
  });
const problems = (page: Page) => page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info').map((p) => p.id.split(':')[0]));
const raised = (r: (number | string)[]) => r.filter((h) => typeof h === 'number' && h !== 0);

async function menuPick(page: Page, x: number, y: number, name: RegExp) {
  await clickCell(page, x, y, { button: 'right' });
  const item = page.locator('.context-menu').getByRole('menuitem', { name });
  await expect(item).toBeVisible();
  await item.click();
}

async function play(page: Page) {
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
}
async function stop(page: Page) {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
}
async function walk(page: Page, from: [number, number, number], angle: number, secs: number) {
  return page.evaluate(
    ([from, angle, secs]) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(from[0] + 0.5, from[1] + 0.5, from[2]);
      p.face(angle);
      const s = p.simulate({ forward: 1 }, secs);
      return { x: s.x, y: s.y, z: s.z, floor: s.floor };
    },
    [from, angle, secs] as const,
  );
}

/** Ground floor and Floor 2 (and Floor 3), each one big room, by hand. Ends on the Ground floor with a player start. */
async function storeys(page: Page, n: number) {
  await drag(page, 'r', [2, 2], [40, 30]);
  for (let i = 1; i < n; i++) {
    await page.getByTestId('floor-add-top').click();
    await expect(page.getByTestId(`floor-${i}`)).toHaveAttribute('aria-selected', 'true');
    await drag(page, 'r', [2, 2], [40, 30]);
  }
  await page.getByTestId('floor-0').click();
  await page.keyboard.press('p');
  await clickCell(page, 20, 15);
}

// ---------------------------------------------------------------- EDT-37 / EDT-40: uphill and downhill drags

const HO1_LAYOUTS = [
  // high room east of the low one, corridor along row 7 (uphill east, downhill west)
  { name: 'east/west', low: [[2, 2], [12, 12]], high: [[24, 2], [34, 12]], corr: [[10, 7], [26, 7]], up: [[13, 7], [25, 7]], dn: [[25, 7], [13, 7]], a: [7, 7], b: [29, 7] },
  // high room south of the low one, corridor along column 7 (uphill south, downhill north)
  { name: 'south/north', low: [[2, 2], [12, 12]], high: [[2, 24], [12, 34]], corr: [[7, 10], [7, 26]], up: [[7, 13], [7, 25]], dn: [[7, 25], [7, 13]], a: [7, 7], b: [7, 29] },
] as const;
type P = [number, number];
for (const L of HO1_LAYOUTS) {
  test(`HO1 EDT-40 ${L.name}: stairs dragged downhill from the high room are the same stairs as dragged uphill, in the corridor`, async ({ page }) => {
    const errors = collectErrors(page);
    await fresh(page, `HO1 ${L.name}`, 16);
    await room(page, L.low[0] as unknown as P, L.low[1] as unknown as P, 0);
    await room(page, L.high[0] as unknown as P, L.high[1] as unknown as P, 4);
    await drag(page, 'h', L.corr[0] as unknown as P, L.corr[1] as unknown as P);
    const got: (number | string)[][] = [];
    for (const [from, to] of [L.up, L.dn]) {
      await drag(page, 's', from as unknown as P, to as unknown as P);
      got.push(await line(page, L.a as unknown as P, L.b as unknown as P));
      expect(await lastToast(page)).not.toMatch(/Too short/);
      await page.keyboard.press('Control+z');
    }
    expect(got[1], 'downhill = uphill').toEqual(got[0]);
    expect(got[0].slice(-4), 'the high room untouched').toEqual([4, 4, 4, 4]);
    expect(raised(got[0]).filter((h) => (h as number) < 4).length, 'stairs in the corridor').toBeGreaterThanOrEqual(2);
    expect(errors).toEqual([]);
  });
}

test('HO2 EDT-40 (FAILS): too short downhill from a platform by a wall: the advice never sends the drag into the wall, and following it never builds stairs going up', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fresh(page, 'HO2', 22);
  await room(page, [2, 2], [20, 14], 0);
  // a platform 4 high, x 4..6, raised by hand: Select a block, PgUp four times
  await drag(page, 'v', [4, 4], [6, 12]);
  await page.getByTestId('map-canvas').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageUp');
  expect(await line(page, [2, 8], [7, 8])).toEqual(['wall', 0, 4, 4, 4, 0]);
  // Downhill from the platform's edge to the one floor cell before the west wall.
  await drag(page, 's', [4, 8], [3, 8]);
  const said = await lastToast(page);
  const advice = /drag (\d+) cells? further/.exec(said);
  if (advice) {
    // Following the advice: further is the wall.
    await drag(page, 's', [4, 8], [3 - Number(advice[1]), 8]);
    const r = await line(page, [2, 8], [7, 8]);
    expect(r, `followed "${said}"`).toEqual(['wall', 0, 4, 4, 4, 0]);
  }
  expect(said, 'no advice that runs into the wall').not.toMatch(/drag \d+ cells? further/);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- EDT-41: stairs inside an opening

test('HO3 EDT-41: an opening painted by hand on Floor 2; stairs dragged part-way inside it, either way, come up through it and are walked', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'HO3', 22);
  await drag(page, 'r', [2, 2], [26, 16]);
  await page.keyboard.press('p');
  await clickCell(page, 4, 4);
  await page.getByTestId('floor-add-top').click();
  await drag(page, 'r', [2, 2], [26, 16]);
  await openTab(page, 'floors');
  await page.getByTestId('tex-search').fill('opening');
  await page.getByTestId('tex-open').click();
  await page.getByTestId('tex-search').fill('');
  await page.locator('[data-tool="floor"]').click();
  await drag(page, null, [10, 8], [14, 8]);
  expect(await line(page, [9, 8], [15, 8], 1)).toEqual([0, 'hole', 'hole', 'hole', 'hole', 'hole', 0]);
  await page.getByTestId('floor-0').click();
  for (const [from, to, back] of [
    [[10, 8], [12, 8], 0],
    [[14, 8], [12, 8], 180],
  ] as const) {
    await page.locator('[data-tool="stairs"]').click();
    await drag(page, null, from as unknown as [number, number], to as unknown as [number, number]);
    const g = await line(page, [9, 8], [15, 8]);
    expect(g, `from ${from} to ${to}`).toContain(10);
    expect(await line(page, [9, 8], [15, 8], 1)).toEqual([0, 'hole', 'hole', 'hole', 'hole', 'hole', 0]);
    await play(page);
    const w = await walk(page, [back === 0 ? 8 : 16, 8, 0], back, 6);
    await stop(page);
    expect(w.floor, 'walked up to Floor 2').toBe(1);
    await page.keyboard.press('Control+z');
  }
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- EDT-42: a door, a window, a lift in the way

test('HO4 EDT-42: through a door (door goes, said, walkable, undo), over a lift (lift goes, said, undo), across a window (kept, said; the Door tool on it makes the way through)', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await fresh(page, 'HO4', 24);
  await drag(page, 'r', [2, 2], [12, 14]);
  await drag(page, 'r', [12, 2], [24, 14]);
  await page.keyboard.press('p');
  await clickCell(page, 4, 4);
  await page.keyboard.press('d');
  await clickCell(page, 12, 5);
  await page.keyboard.press('w');
  await clickCell(page, 12, 9);
  await drag(page, 'v', [8, 12], [9, 12]);
  await page.getByTestId('prop-lift').check({ force: true });
  const built = await snapshot(page);
  // door
  await drag(page, 's', [7, 5], [17, 5]);
  expect(await lastToast(page)).toMatch(/took the door at 12, 5 away/);
  expect((await line(page, [12, 5], [12, 5]))[0]).toEqual(expect.any(Number));
  await play(page);
  const w1 = await walk(page, [6, 5, 0], 0, 6);
  await stop(page);
  expect(w1.x, 'through where the door was').toBeGreaterThan(15);
  await page.keyboard.press('Control+z');
  expect(await snapshot(page)).toBe(built);
  // lift
  await drag(page, 's', [5, 12], [11, 12]);
  expect(await lastToast(page)).toMatch(/replaced the lift/);
  expect((await line(page, [4, 12], [11, 12])).some((h) => String(h).startsWith('lift'))).toBe(false);
  await page.keyboard.press('Control+z');
  expect(await snapshot(page)).toBe(built);
  // window
  await drag(page, 's', [7, 9], [17, 9]);
  expect(await lastToast(page)).toMatch(/window at 12, 9 stays/);
  expect((await line(page, [12, 9], [12, 9]))[0]).toMatch(/^window/);
  await page.keyboard.press('d');
  await clickCell(page, 12, 9);
  expect((await line(page, [12, 9], [12, 9]))[0]).toMatch(/^door/);
  await play(page);
  await walk(page, [6, 9, 0], 0, 3);
  const w2 = await page.evaluate(() => {
    const p = window.sfm.play;
    p.face(0);
    p.simulate({ use: true }, 0.2);
    p.simulate({}, 2);
    const s = p.simulate({ forward: 1 }, 6);
    return { x: s.x };
  });
  await stop(page);
  expect(w2.x, 'through the door made from the window').toBeGreaterThan(15);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- EDT-43: removal

test('HO5 EDT-43: two staircases drawn side by side are removed one at a time, also after Save and reopening the project', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'HO5 pair', 22);
  await drag(page, 'r', [2, 2], [30, 20]);
  await drag(page, 's', [5, 6], [12, 6]);
  await drag(page, 's', [5, 7], [12, 7]);
  const r6 = await line(page, [4, 6], [13, 6]);
  const r7 = await line(page, [4, 7], [13, 7]);
  await menuPick(page, 8, 6, /^Remove stairs$/);
  expect(await line(page, [4, 7], [13, 7])).toEqual(r7);
  expect(raised(await line(page, [4, 6], [13, 6]))).toEqual([]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await page.reload();
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const open = page.getByRole('button', { name: /^Open HO5 pair/ });
  await expect(page.getByTestId('editor').or(open)).toBeVisible();
  if (!(await page.getByTestId('editor').isVisible())) await open.click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.setView({ zoom: 22, x: 20, y: 20 }));
  await menuPick(page, 8, 7, /^Remove stairs$/);
  expect(await line(page, [4, 6], [13, 6])).toEqual(r6);
  expect(raised(await line(page, [4, 7], [13, 7]))).toEqual([]);
  expect(errors).toEqual([]);
});

test('HO6 EDT-43 (FAILS, regression from f0b6f5e): side by side, the second drawn one cell later: Remove stairs on either takes all of it and none of the other', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fresh(page, 'HO6', 22);
  await drag(page, 'r', [2, 2], [30, 20]);
  await drag(page, 's', [5, 6], [12, 6]);
  await drag(page, 's', [6, 7], [13, 7]);
  const r6 = await line(page, [4, 6], [14, 6]);
  const r7 = await line(page, [4, 7], [14, 7]);
  await menuPick(page, 9, 7, /^Remove stairs$/);
  const a = { r6: await line(page, [4, 6], [14, 6]), left: raised(await line(page, [4, 7], [14, 7])) };
  await page.keyboard.press('Control+z');
  await menuPick(page, 9, 6, /^Remove stairs$/);
  const b = { left: raised(await line(page, [4, 6], [14, 6])), r7: await line(page, [4, 7], [14, 7]) };
  expect(a, 'second removed').toEqual({ r6, left: [] });
  expect(b, 'first removed').toEqual({ left: [], r7 });
  expect(errors).toEqual([]);
});

async function crossing(page: Page, name: string) {
  await fresh(page, name, 22);
  await drag(page, 'r', [2, 2], [30, 24]);
  await page.keyboard.press('p');
  await clickCell(page, 25, 20);
  await drag(page, 's', [4, 15], [14, 15]);
  await drag(page, 's', [9, 11], [9, 21]);
  return { rx: await line(page, [3, 15], [15, 15]), cy: await line(page, [9, 10], [9, 22]) };
}

test('HO7a EDT-43: crossing staircases drawn by hand: removing the first one drawn leaves the second whole', async ({ page }) => {
  const errors = collectErrors(page);
  const { cy } = await crossing(page, 'HO7a');
  await menuPick(page, 6, 15, /^Remove stairs$/);
  expect(await line(page, [9, 10], [9, 22])).toEqual(cy);
  expect(errors).toEqual([]);
});

test('HO7c EDT-43 (FAILS): crossing staircases drawn by hand: Remove stairs on the first one drawn takes all of it, not only the part before the crossing', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await crossing(page, 'HO7c');
  await menuPick(page, 6, 15, /^Remove stairs$/);
  const rest = (await line(page, [3, 15], [15, 15])).filter((_, i) => i !== 6);
  expect(raised(rest), 'nothing of the east stairs left but the crossing stair').toEqual([]);
  expect(errors).toEqual([]);
});

test('HO7b EDT-43 (FAILS): crossing staircases drawn by hand: removing the second one drawn leaves the first whole (no pit in it)', async ({ page }) => {
  const errors = collectErrors(page);
  const { rx } = await crossing(page, 'HO7b');
  await menuPick(page, 9, 13, /^Remove stairs$/);
  expect(await line(page, [3, 15], [15, 15])).toEqual(rx);
  expect(errors).toEqual([]);
});

test('HO8 EDT-43: on Floor 2, the right-click eraser and the Erase tool on the opening take the stairs below away and close it (one undo each); low stairs below are not offered from above', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'HO8');
  await storeys(page, 2);
  await drag(page, 's', [5, 8], [16, 8]);
  await drag(page, 's', [5, 20], [7, 20]);
  const built = await snapshot(page);
  await page.getByTestId('floor-1').click();
  await page.getByTestId('right-erase').click();
  await clickCell(page, 10, 8, { button: 'right' });
  expect(raised(await line(page, [4, 8], [17, 8], 0))).toEqual([]);
  expect(await line(page, [4, 8], [17, 8], 1)).not.toContain('hole');
  expect(await line(page, [4, 8], [17, 8], 1)).not.toContain('empty');
  await page.keyboard.press('Control+z');
  expect(await snapshot(page)).toBe(built);
  await page.getByTestId('right-erase').click();
  await page.keyboard.press('e');
  await clickCell(page, 12, 8);
  expect(raised(await line(page, [4, 8], [17, 8], 0))).toEqual([]);
  expect(await line(page, [4, 8], [17, 8], 1)).not.toContain('hole');
  await page.keyboard.press('Control+z');
  expect(await snapshot(page)).toBe(built);
  await clickCell(page, 6, 20, { button: 'right' });
  const items = await page.locator('.context-menu [role="menuitem"]').allInnerTexts();
  await page.keyboard.press('Escape');
  expect(items.filter((l) => /^Remove stairs/.test(l))).toEqual([]);
  expect(errors).toEqual([]);
});

test('HO9 EDT-43 (FAILS): a project saved by an older build (33b3647): stairs found and removed from both floors; new stairs drawn beside the old ones are removed on their own', async ({
  page,
}) => {
  const errors = collectErrors(page);
  test.skip(!existsSync(OLD_SFM), 'needs the old backup made by critic5-editor-probe-old O0');
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('import-input').setInputFiles(OLD_SFM);
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => window.sfm.setView({ zoom: 18, x: 20, y: 20 }));
  const opened = await snapshot(page);
  const r6 = await line(page, [4, 6], [13, 6]);
  const r7 = await line(page, [4, 7], [13, 7]);
  expect(raised(r6).length).toBeGreaterThan(3);
  // stairs up to Floor 2, removed from Floor 2
  await page.getByTestId('floor-1').click();
  await menuPick(page, 27, 10, /^Remove stairs \(from Ground floor\)$/);
  expect(raised(await line(page, [21, 10], [34, 10], 0))).toEqual([]);
  expect(await line(page, [21, 10], [34, 10], 1)).not.toContain('hole');
  await page.keyboard.press('Control+z');
  expect(await snapshot(page)).toBe(opened);
  await page.getByTestId('floor-0').click();
  // new stairs beside the old pair
  await drag(page, 's', [5, 8], [12, 8]);
  await menuPick(page, 8, 8, /^Remove stairs$/);
  expect({ r6: await line(page, [4, 6], [13, 6]), r7: await line(page, [4, 7], [13, 7]) }).toEqual({ r6, r7 });
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- EDT-37: storeys, play, enemies

test('HO10 EDT-37: three storeys by hand, stairs up in all four directions, each walked up and down; an enemy dropped on Floor 2 comes down the stairs to the player', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await fresh(page, 'HO10');
  await storeys(page, 3);
  const G = [
    { from: [5, 5], to: [16, 5], angle: 0, start: [4, 5] },
    { from: [36, 8], to: [25, 8], angle: 180, start: [37, 8] },
    { from: [5, 10], to: [5, 21], angle: 90, start: [5, 9] },
    { from: [36, 26], to: [36, 15], angle: 270, start: [36, 27] },
  ] as const;
  for (const s of G) await drag(page, 's', s.from as unknown as [number, number], s.to as unknown as [number, number]);
  await page.getByTestId('floor-1').click();
  await drag(page, 's', [30, 20], [19, 20]);
  // an enemy on Floor 2, dragged from the Creatures tab
  await openTab(page, 'enemies');
  const enemy = page.locator('[data-testid="thing-enemy_zombie"]').or(page.locator('[data-testid^=thing-enemy_]').first()).first();
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const at = await cellPoint(page, 20, 6);
  await enemy.dragTo(page.getByTestId('map-canvas'), { targetPosition: { x: at.x - box.x, y: at.y - box.y } });
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[1].things.some((t) => t.type.startsWith('enemy_')))).toBe(true);
  expect(await problems(page)).toEqual([]);
  await page.getByTestId('floor-0').click();
  await play(page);
  for (const s of G) {
    const up = await walk(page, [s.start[0], s.start[1], 0], s.angle, 5);
    expect(up.floor, `up ${s.angle}`).toBe(1);
    const down = await walk(page, [Math.floor(up.x), Math.floor(up.y), 1], (s.angle + 180) % 360, 5);
    expect(down.floor, `down ${s.angle}`).toBe(0);
  }
  const up3 = await walk(page, [31, 20, 1], 180, 5);
  expect(up3.floor, 'up to Floor 3').toBe(2);
  // the enemy comes to the player on the Ground floor
  const trace = await page.evaluate(() => {
    const p = window.sfm.play;
    p.restart();
    p.holdTime(true);
    p.teleport(3.5, 5.5, 0);
    const e0 = p.state()!.enemies[0];
    const out: string[] = [`start ${e0.x.toFixed(1)},${e0.y.toFixed(1)},z${e0.z.toFixed(1)} nav ${p.navDistance(e0.x, e0.y, e0.z)}`];
    p.wakeAll();
    for (let i = 0; i < 80; i++) {
      p.setCondition(100, 100);
      p.teleport(3.5, 5.5, 0);
      const s = p.simulate({}, 0.5);
      const e = s.enemies[0];
      out.push(`${e.x.toFixed(1)},${e.y.toFixed(1)},z${e.z.toFixed(1)} ${e.mode}`);
      // down on the Ground floor (or its bottom stair) and close enough to attack the player
      if (e.z < 1.5 && Math.hypot(e.x - s.x, e.y - s.y) < 5 && e.mode === 'attack') return { met: true, out };
    }
    return { met: false, out };
  });
  console.log('HO10 enemy', JSON.stringify(trace.out.filter((_, i) => i % 4 === 0 || i === trace.out.length - 1)));
  await stop(page);
  expect(trace.met, 'the enemy came down the stairs').toBe(true);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- EDT-39: the Level Exit and the start

test('HO11 EDT-39: the Level Exit tool refuses the start; an exit dragged onto it is a warning in Problems; right-click deletes the exit, not the start; a two-map game is played to the end', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'HO11', 28);
  await drag(page, 'r', [3, 3], [22, 12]);
  await page.keyboard.press('p');
  await clickCell(page, 5, 7);
  await page.keyboard.press('x');
  await clickCell(page, 5, 7);
  expect(await lastToast(page)).toContain('The player starts here');
  await clickCell(page, 14, 7);
  await page.keyboard.press('v');
  await dragCells(page, [14, 7], [5, 7]);
  expect(await problems(page)).toContain('exit-at-start');
  await expect(page.getByTestId('bottom-panel')).toContainText('right where the player starts');
  await menuPick(page, 5, 7, /^Delete level exit/);
  expect(await page.evaluate(() => window.sfm.things().map((t) => t.type))).toEqual(['player_start']);
  await page.keyboard.press('x');
  await clickCell(page, 14, 7);
  await openTab(page, 'maps');
  await page.getByTestId('add-map').click();
  await page.getByTestId('new-map-dialog').getByTestId('template-empty').click();
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('map-row')).toHaveCount(2);
  await page.evaluate(() => window.sfm.setView({ zoom: 28, x: 20, y: 20 }));
  await drag(page, 'r', [3, 3], [22, 12]);
  await page.keyboard.press('p');
  await clickCell(page, 5, 9);
  await page.keyboard.press('x');
  await clickCell(page, 12, 9);
  await page.getByTestId('map-row').first().click();
  await page.getByTestId('play-button').click();
  for (const done of [/Map complete/i, /finished the game/i]) {
    for (let i = 0; i < 20; i++) {
      const sc = await page.evaluate(() => window.sfm.shell.screen());
      if (sc === 'play' && (await page.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2))) break;
      if (sc && sc !== 'play') await page.evaluate(() => window.sfm.shell.skipStory());
      await page.waitForTimeout(300);
    }
    await page.evaluate(() => window.sfm.play.face(0));
    await page.keyboard.down('w');
    await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 20_000 });
    await page.keyboard.up('w');
    await expect(page.getByTestId('play-done')).toContainText(done);
    if (/Map complete/.test(done.source)) await page.getByTestId('play-next').click();
  }
  await page.getByTestId('play-done-exit').click();
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- EDT-44 / EDT-45

test('HO12 EDT-44/45: filters (no Opening under a condition, Glass Floor Panels under Glass, Gold Mosaic under Panels); exit texts; Game settings Esc and Ctrl+Z / Ctrl+Y', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, 'HO12', 'starter-room');
  const names = (slot: string) =>
    page
      .getByTestId(`tex-grid-${slot}`)
      .locator('.tex-card')
      .evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim()));
  await openTab(page, 'floors');
  for (const c of ['clean', 'worn', 'damaged', 'dirty']) {
    await page.getByTestId(`tex-condition-${c}`).click();
    expect((await names('floor')).some((n) => /^Opening/.test(n)), c).toBe(false);
    await page.getByTestId(`tex-condition-${c}`).click();
  }
  await page.getByTestId('tex-structure-metal').click();
  expect((await names('floor')).some((n) => /Glass Floor Panels/.test(n))).toBe(false);
  await page.getByTestId('tex-structure-metal').click();
  await page.getByTestId('tex-structure-glass').click();
  expect((await names('floor')).some((n) => /Glass Floor Panels/.test(n))).toBe(true);
  await page.getByTestId('tex-structure-glass').click();
  await openTab(page, 'ceilings');
  await page.getByTestId('tex-structure-plaster').click();
  expect((await names('ceiling')).some((n) => /Gold Mosaic/.test(n))).toBe(false);
  await page.getByTestId('tex-structure-plaster').click();
  await page.getByTestId('tex-structure-panels').click();
  expect((await names('ceiling')).some((n) => /Gold Mosaic/.test(n))).toBe(true);
  await page.getByTestId('tex-structure-panels').click();
  // Game settings
  await openTab(page, 'weapons');
  await page.getByTestId('sidebar').getByRole('button', { name: 'Game settings' }).click();
  await page.getByTestId('game-settings-tabs').getByRole('radio', { name: 'Weapons' }).click();
  const damage = page.getByTestId('gs-weapon-pistol-damage');
  const was = await damage.inputValue();
  const d = () => page.evaluate(() => (window.sfm.gameSettings().weapons as Record<string, { damage: number }>).pistol?.damage);
  const d0 = await d();
  await damage.fill('91');
  await damage.press('Escape');
  await expect(damage).toHaveValue(was);
  await expect(page.getByTestId('gs-weapons')).toBeVisible();
  await damage.fill('19');
  await damage.press('Tab');
  await expect.poll(d).toBe(19);
  await page.getByTestId('gs-weapons-search').fill('shotgun');
  const tick = page.getByTestId('gs-weapon-shotgun-start');
  const t0 = await tick.isChecked();
  await tick.click();
  await page.keyboard.press('Control+z');
  await expect(tick).toBeChecked({ checked: t0 });
  expect(await d()).toBe(19);
  await page.keyboard.press('Control+y');
  await expect(tick).toBeChecked({ checked: !t0 });
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(d).toBe(d0);
  await page.getByTestId('gs-weapons-search').blur();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('gs-weapons')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('HO13 EDT-44: the stairs label drawn while dragging stays inside the map view at its right edge and at its bottom edge', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'HO13', 22);
  // Watch what the map draws (read only): every stairs label, where it lands on the canvas.
  await page.evaluate(() => {
    const w = window as unknown as { __labels: { text: string; left: number; right: number; mid: number; cw: number; ch: number }[] };
    w.__labels = [];
    const orig = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (this: CanvasRenderingContext2D, text: string, x: number, y: number, max?: number) {
      if (/steps? (up|down)|Too short/.test(String(text))) {
        const t = this.getTransform();
        const wd = this.measureText(String(text)).width;
        w.__labels.push({ text: String(text), left: t.a * x + t.e, right: t.a * (x + wd) + t.e, mid: t.d * y + t.f, cw: this.canvas.width, ch: this.canvas.height });
      }
      return max === undefined ? orig.call(this, text, x, y) : orig.call(this, text, x, y, max);
    };
  });
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const lastCol = Math.min(46, Math.floor((box.width - 20) / 22) - 1);
  const lastRow = Math.min(46, Math.floor((box.height - 20) / 22) - 1);
  await drag(page, 'r', [1, 1], [lastCol, lastRow]);
  const last = () =>
    page.evaluate(() => {
      const l = (window as unknown as { __labels: { text: string; left: number; right: number; mid: number; cw: number; ch: number }[] }).__labels;
      return l[l.length - 1] ?? null;
    });
  for (const [from, to] of [
    [[lastCol - 9, 6], [lastCol - 1, 6]],
    [[8, lastRow - 9], [8, lastRow - 1]],
  ] as const) {
    await page.keyboard.press('s');
    const a = await cellPoint(page, from[0], from[1]);
    const b = await cellPoint(page, to[0], to[1]);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.waitForTimeout(150);
    const l = await last();
    await page.mouse.up();
    await page.keyboard.press('Control+z');
    expect(l, `a label while dragging to ${to}`).not.toBeNull();
    expect(l!.left, `${l!.text}: left edge`).toBeGreaterThanOrEqual(0);
    expect(l!.right, `${l!.text}: right edge`).toBeLessThanOrEqual(l!.cw);
    expect(l!.mid + 8, `${l!.text}: bottom`).toBeLessThanOrEqual(l!.ch);
  }
  expect(errors).toEqual([]);
});

test('HO14 EDT-37: "Too short" advice that can be followed: uphill with room behind says start further back, and doing so builds them; downhill says drag further, and doing so builds them; uphill from a wall says there is no floor behind', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fresh(page, 'HO14', 16);
  await room(page, [2, 2], [12, 12], 0);
  await room(page, [24, 2], [34, 12], 4);
  await drag(page, 'h', [10, 7], [26, 7]);
  // uphill, ending one cell into the high room, starting one cell before it
  await drag(page, 's', [24, 7], [25, 7]);
  const up = await lastToast(page);
  expect(up).toMatch(/Too short: start (\d+) cells? further back/);
  const back = Number(/start (\d+)/.exec(up)![1]);
  await drag(page, 's', [24 - back, 7], [25, 7]);
  expect(raised(await line(page, [24 - back, 7], [24, 7])).length, `followed "${up}"`).toBeGreaterThan(0);
  expect(await problems(page)).not.toContain('stairs-dead-end');
  await page.keyboard.press('Control+z');
  // downhill, from the high room's edge one cell into the corridor
  await drag(page, 's', [25, 7], [24, 7]);
  const dn = await lastToast(page);
  expect(dn).toMatch(/Too short: drag (\d+) cells? further to get down/);
  const more = Number(/drag (\d+)/.exec(dn)![1]);
  await drag(page, 's', [25, 7], [24 - more, 7]);
  const built = await line(page, [24 - more, 7], [25, 7]);
  expect(raised(built).filter((h) => (h as number) < 4).length, `followed "${dn}": ${built}`).toBeGreaterThan(0);
  expect(built[built.length - 1]).toBe(4);
  await page.keyboard.press('Control+z');
  // uphill from right by the west wall onto a platform 4 high: no floor behind
  await drag(page, 'v', [4, 3], [6, 6]);
  await page.getByTestId('map-canvas').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageUp');
  await drag(page, 's', [3, 4], [4, 4]);
  const wall = await lastToast(page);
  expect(wall).toMatch(/no floor for them behind where you started/);
  expect(wall).not.toMatch(/further back/);
  expect(errors).toEqual([]);
});
