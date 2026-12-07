/**
 * Critic 4 (editor): new bugs found on 2026-12-07 (build of 04:08). Each test says what the owner should
 * get; those marked NEW BUG fail on that build. The last test (512 map) is a check that passed.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors } from './helpers';

const SHOTS = '.agents/critic4-editor/shots';

async function built(page: Page, src: string) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (s) => {
    await window.sfm.newProject('New bugs', 'empty');
    new Function('sfm', s)(window.sfm);
  }, src);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function row(page: Page, y: number, x0: number, x1: number, f = -1) {
  return page.evaluate(
    ([y, x0, x1, f]) => {
      const level = window.sfm.getLevel()!;
      const cur = window.sfm.floors().find((q) => q.current)!.id;
      const floor = f < 0 ? level.floors.find((q) => q.id === cur)! : level.floors[f];
      const out: (number | string)[] = [];
      for (let x = x0; x <= x1; x++) {
        const c = floor.cells[y * floor.width + x];
        out.push(c.kind !== 'floor' ? c.kind : c.floor === 'open' ? 'hole' : c.window ? `window${c.floorHeight}` : c.lift ? `lift${c.floorHeight}` : c.floorHeight);
      }
      return out;
    },
    [y, x0, x1, f] as const,
  );
}

async function stairsDrag(page: Page, from: [number, number], to: [number, number], shot?: string) {
  await page.keyboard.press('s');
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 9 });
  if (shot) await page.screenshot({ path: `${SHOTS}/${shot}` });
  await page.mouse.up();
}

test('NEW BUG (MEDIUM) EDT-38: a Level Exit clicked onto the player start is accepted, hides the start, the map check says nothing, and the map ends the moment it starts', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await built(page, `sfm.createRoom(3,3,20,10); sfm.setView({zoom:28,x:20,y:20});`);
  await page.keyboard.press('p');
  await clickCell(page, 6, 7);
  await page.keyboard.press('x');
  await clickCell(page, 6, 7);
  await page.screenshot({ path: `${SHOTS}/newbug-exit-on-start-editor.png` });
  const onStart = await page.evaluate(() => window.sfm.things().filter((t) => t.type === 'exit').length);
  const said = await page.evaluate(() => window.sfm.problems().map((p) => p.id));
  await page.evaluate(() => window.sfm.play.start());
  await page.waitForTimeout(1200);
  const endedAtOnce = await page.getByTestId('play-done').isVisible();
  await page.screenshot({ path: `${SHOTS}/newbug-exit-on-start-play.png` });
  await page.evaluate(() => window.sfm.play.stop());
  // Either the click is refused ("not on the player start"), or the map check warns before Play.
  expect({ refused: onStart === 0, warned: said.some((id) => /exit/.test(id)), endedAtOnce }).toMatchObject({ endedAtOnce: false });
  expect(errors).toEqual([]);
});

test('NEW BUG (MEDIUM) EDT-37: dragging stairs from the higher room down to the lower one says "Too short: start 1 cell further back" with 7 cells free, and starting further back digs the stairs into the higher room', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await built(
    page,
    `sfm.createRoom(4,4,10,8); sfm.createRoom(19,4,8,8,{floorHeight:4}); sfm.connect({x:12,y:7},{x:20,y:7}); sfm.placePlayerStart(6,7,0); sfm.setView({zoom:30,x:20,y:20});`,
  );
  // From the doorway of the high room (x 20) back along the corridor to the low room (x 13): 4 steps down, 8 cells.
  await stairsDrag(page, [20, 7], [13, 7], 'newbug-reverse-drag-preview.png');
  const r = await row(page, 7, 12, 22);
  const toast = await page.getByTestId('toasts').innerText().catch(() => '');
  // The same stairs the forward drag (13 -> 20) builds: in the corridor, the high room's floor untouched.
  expect({ toast: /Too short/.test(toast), corridorHasStairs: r.slice(1, 8).some((h) => h === 2), highRoomUntouched: r.slice(8).every((h) => h === 4) }).toEqual({
    toast: false,
    corridorHasStairs: true,
    highRoomUntouched: true,
  });
  expect(errors).toEqual([]);
});

test('NEW BUG (MEDIUM) EDT-37: stairs dragged inside an opening cut in Floor 2 stop at height 5, under the hole; the preview does not say they miss Floor 2 or how to fix it', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await built(
    page,
    `sfm.createRoom(2,2,22,12); sfm.addFloor('top'); sfm.switchFloor(1); sfm.createRoom(2,2,22,12); sfm.paint([{x:10,y:8},{x:11,y:8},{x:12,y:8},{x:13,y:8},{x:14,y:8}],'floor','open'); sfm.switchFloor(0); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:28,x:20,y:20});`,
  );
  await stairsDrag(page, [10, 8], [14, 8], 'newbug-stairs-inside-shaft.png');
  const r = await row(page, 8, 9, 15, 0);
  const toast = await page.getByTestId('toasts').innerText().catch(() => '');
  // Reaching Floor 2 (top at 10), or a message saying how to reach it.
  expect(r.includes(10) || /Floor 2/.test(toast)).toBe(true);
  expect(errors).toEqual([]);
});

test('NEW BUG (LOW) EDT-36/37: stairs dragged across a window keep the window inside them (no way through); Remove stairs on each half then leaves a platform 6 steps up', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await built(page, `sfm.createRoom(2,2,10,10); sfm.createRoom(11,2,10,10); sfm.placeWindow(11,6); sfm.placeDoor(11,9); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:28,x:20,y:20});`);
  await stairsDrag(page, [7, 6], [15, 6], 'newbug-stairs-through-window.png');
  const r = await row(page, 6, 6, 16);
  for (const x of [9, 14]) {
    await clickCell(page, x, 6, { button: 'right' });
    await page.locator('.context-menu').getByRole('menuitem', { name: /^Remove stairs/ }).click();
  }
  const after = await row(page, 6, 6, 16);
  console.log('window', JSON.stringify(r), JSON.stringify(after));
  await page.screenshot({ path: `${SHOTS}/newbug-window-stairs-removed.png` });
  expect(after.filter((h) => typeof h === 'number' && h > 0)).toEqual([]);
  expect(errors).toEqual([]);
});

test('NEW BUG (LOW) EDT-37: stairs dragged over a lift change the lift cells to different heights; through a door they delete the door without a word', async ({ page }) => {
  const errors = collectErrors(page);
  await built(
    page,
    `sfm.createRoom(2,2,12,10); sfm.createRoom(13,2,10,10); sfm.placeDoor(13,5); sfm.setLift([{x:7,y:8},{x:8,y:8}]); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:28,x:20,y:20});`,
  );
  await stairsDrag(page, [4, 8], [11, 8]);
  const lift = await page.evaluate(() => [window.sfm.getCell(7, 8)!, window.sfm.getCell(8, 8)!].filter((c) => !!c.lift).map((c) => c.floorHeight));
  await stairsDrag(page, [10, 5], [17, 5]);
  const door = await page.evaluate(() => !!window.sfm.getCell(13, 5)!.door);
  const toast = await page.getByTestId('toasts').innerText().catch(() => '');
  expect({ liftLevel: new Set(lift).size <= 1, doorKeptOrSaid: door || /door/i.test(toast) }).toEqual({ liftLevel: true, doorKeptOrSaid: true });
  expect(errors).toEqual([]);
});

test('NEW BUG (LOW) EDT-36: two staircases built side by side are removed together by "Remove stairs" on one of them', async ({ page }) => {
  const errors = collectErrors(page);
  await built(page, `sfm.createRoom(2,2,24,14); sfm.createStairs({x:6,y:6},{x:12,y:6}); sfm.createStairs({x:6,y:7},{x:12,y:7}); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:28,x:20,y:20});`);
  await clickCell(page, 9, 6, { button: 'right' });
  await page.locator('.context-menu').getByRole('menuitem', { name: /^Remove stairs/ }).click();
  expect(await row(page, 7, 6, 12)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(errors).toEqual([]);
});

test('NEW BUG (LOW) EDT-36: on Floor 2 the right-click eraser over stairs from below erases the opening into empty space (a new warning) instead of taking the stairs away', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await built(page, `sfm.createRoom(2,2,22,12); sfm.addFloor('top'); sfm.switchFloor(1); sfm.createRoom(2,2,22,12); sfm.switchFloor(0); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:28,x:20,y:20});`);
  await stairsDrag(page, [4, 8], [15, 8]);
  await page.evaluate(() => window.sfm.switchFloor(1));
  await page.getByTestId('right-erase').click();
  await clickCell(page, 10, 8, { button: 'right' });
  const up = await row(page, 8, 8, 15, 1);
  const ground = await row(page, 8, 4, 15, 0);
  expect({ emptyUpstairs: up.includes('empty'), stairsLeft: ground.some((h) => typeof h === 'number' && h > 0) }).toEqual({ emptyUpstairs: false, stairsLeft: false });
  expect(errors).toEqual([]);
});

test('NEW BUG (LOW) floor below: stairs that stay in a room below (not reaching this floor) are labelled "stairs up from Ground floor", and "Remove stairs (from Ground floor)" is offered on solid floor over them', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await built(page, `sfm.createRoom(2,2,22,12); sfm.addFloor('top'); sfm.switchFloor(1); sfm.createRoom(2,2,22,12); sfm.switchFloor(0); sfm.createStairs({x:5,y:5},{x:7,y:5}); sfm.placePlayerStart(4,8,0); sfm.setView({zoom:28,x:20,y:20});`);
  await page.evaluate(() => window.sfm.switchFloor(1));
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}/newbug-below-label-on-low-stairs.png` });
  await clickCell(page, 6, 5, { button: 'right' });
  const labels = await page.locator('.context-menu [role="menuitem"]').allInnerTexts();
  expect(labels.some((l) => /^Remove stairs \(from/.test(l))).toBe(false);
  expect(errors).toEqual([]);
});

test('check: stairs on a 512 x 512 map, far corner, by hand: built, removed, undone, quickly', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Big', 'empty');
    window.sfm.buildLevel(
      {
        width: 512,
        height: 512,
        rooms: [
          { id: 'a', x: 480, y: 480, w: 14, h: 12 },
          { id: 'b', x: 497, y: 480, w: 12, h: 12, floorHeight: 6 },
        ],
        links: [{ from: 'a', to: 'b' }],
        start: 'a',
      },
      { replace: true },
    );
    window.sfm.setView({ zoom: 28, x: 400 - 490 * 28, y: 300 - 486 * 28 });
  });
  const r0 = await row(page, 486, 490, 500);
  const t0 = Date.now();
  await stairsDrag(page, [493, 486], [497, 486], 'check-512-stairs.png');
  const t1 = Date.now() - t0;
  const r1 = await row(page, 486, 490, 500);
  await clickCell(page, 495, 486, { button: 'right' });
  await page.locator('.context-menu').getByRole('menuitem', { name: /^Remove stairs/ }).click();
  const r2 = await row(page, 486, 490, 500);
  await page.keyboard.press('Control+z');
  const r3 = await row(page, 486, 490, 500);
  console.log('512', JSON.stringify({ r0, r1, r2, r3, ms: t1 }));
  expect(r1).not.toEqual(r0);
  expect(r2).not.toContain('empty');
  expect(r3).toEqual(r1);
  expect(errors).toEqual([]);
});
