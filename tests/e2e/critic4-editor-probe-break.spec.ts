/**
 * Critic 4 (editor) probes: trying to break the stairs. Records what happens (console + shots).
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors } from './helpers';

const SHOTS = '.agents/critic4-editor/shots';

async function row(page: Page, y: number, x0: number, x1: number, f = -1) {
  return page.evaluate(
    ([y, x0, x1, f]) => {
      const level = window.sfm.getLevel()!;
      const cur = window.sfm.floors().find((x) => x.current)!.id;
      const floor = f === -1 ? level.floors.find((fl) => fl.id === cur)! : level.floors[f];
      const out: (number | string)[] = [];
      for (let x = x0; x <= x1; x++) {
        const c = floor.cells[y * floor.width + x];
        if (!c) {
          out.push('off');
          continue;
        }
        out.push(
          c.kind === 'floor'
            ? c.floor === 'open'
              ? 'opening'
              : c.door
                ? `D${c.floorHeight}`
                : c.window
                  ? `W${c.floorHeight}`
                  : c.lift
                    ? `L${c.floorHeight}`
                    : c.water
                      ? `~${c.floorHeight}`
                      : c.floorHeight
            : c.kind,
        );
      }
      return out;
    },
    [y, x0, x1, f] as const,
  );
}
async function col(page: Page, x: number, y0: number, y1: number) {
  return page.evaluate(
    ([x, y0, y1]) => {
      const level = window.sfm.getLevel()!;
      const cur = window.sfm.floors().find((q) => q.current)!.id;
      const floor = level.floors.find((fl) => fl.id === cur)!;
      const out: (number | string)[] = [];
      for (let y = y0; y <= y1; y++) {
        const c = floor.cells[y * floor.width + x];
        out.push(c ? (c.kind === 'floor' ? c.floorHeight : c.kind) : 'off');
      }
      return out;
    },
    [x, y0, y1] as const,
  );
}

async function drag(page: Page, from: [number, number], to: [number, number], shot?: string, tool = 's') {
  if (tool) await page.keyboard.press(tool);
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  if (shot) await page.screenshot({ path: `${SHOTS}/${shot}` });
  const label = await page.evaluate(() => (document.querySelector('[data-testid="map-canvas"]') as HTMLCanvasElement | null)?.getAttribute('aria-label'));
  await page.mouse.up();
  return label;
}

async function fresh(page: Page, build: string) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (src) => {
    await window.sfm.newProject('Probe', 'empty');
    await new Function('sfm', src)(window.sfm);
  }, build);
  await expect(page.getByTestId('editor')).toBeVisible();
}

const menuLabels = (page: Page) => page.locator('.context-menu [role="menuitem"]').allInnerTexts();
const toasts = (page: Page) => page.getByTestId('toasts').innerText().catch(() => '');
const probs = (page: Page) => page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}: ${p.message}`));
async function removeVia(page: Page, x: number, y: number, which = /^Remove stairs/) {
  await clickCell(page, x, y, { button: 'right' });
  const labels = await menuLabels(page);
  const item = page.locator('.context-menu').getByRole('menuitem', { name: which }).first();
  if (await item.count()) await item.click();
  else await page.keyboard.press('Escape');
  return labels.filter((l) => /stairs/i.test(l));
}

test('B1 stairs across a door and across a window', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(
    page,
    `sfm.createRoom(2,2,10,10); sfm.createRoom(11,2,10,10); sfm.placeDoor(11,6); sfm.placeWindow(11,9); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:28,x:20,y:20});`,
  );
  console.log('B1 before door row', JSON.stringify(await row(page, 6, 6, 16)), 'window row', JSON.stringify(await row(page, 9, 6, 16)));
  const l1 = await drag(page, [7, 6], [15, 6], 'b1-01-door-preview.png');
  console.log('B1 door row after', JSON.stringify(await row(page, 6, 6, 16)), await toasts(page), l1);
  console.log('B1 door remove menu', JSON.stringify(await removeVia(page, 9, 6)));
  console.log('B1 door row after remove at 9', JSON.stringify(await row(page, 6, 6, 16)));
  console.log('B1 door remove menu at 14', JSON.stringify(await removeVia(page, 14, 6)));
  console.log('B1 door row after remove at 14', JSON.stringify(await row(page, 6, 6, 16)));
  await page.screenshot({ path: `${SHOTS}/b1-02-door-after-remove.png` });
  await drag(page, [7, 9], [15, 9], 'b1-03-window-preview.png');
  console.log('B1 window row after', JSON.stringify(await row(page, 9, 6, 16)), await toasts(page));
  console.log('B1 window remove menu', JSON.stringify(await removeVia(page, 9, 9)));
  console.log('B1 window row after remove', JSON.stringify(await row(page, 9, 6, 16)));
  console.log('B1 window remove menu 14', JSON.stringify(await removeVia(page, 14, 9)));
  console.log('B1 window row after remove 14', JSON.stringify(await row(page, 9, 6, 16)));
  await page.screenshot({ path: `${SHOTS}/b1-04-window-after.png` });
  console.log('B1 problems', JSON.stringify(await probs(page)));
  console.log('B1 errors', JSON.stringify(errors));
});

test('B2 map edge, crossing and adjacent staircases', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, `sfm.createRoom(30,2,18,14); sfm.createRoom(2,20,24,14); sfm.placePlayerStart(34,6,0); sfm.setView({zoom:16,x:10,y:10});`);
  // map edge: 48 wide; room x 30..47 (wall at 47). drag stairs toward the edge
  await drag(page, [40, 8], [47, 8], 'b2-01-edge-preview.png');
  console.log('B2 edge row', JSON.stringify(await row(page, 8, 38, 47)), JSON.stringify(await row(page, 7, 38, 47)), await toasts(page));
  console.log('B2 edge remove', JSON.stringify(await removeVia(page, 45, 8)), JSON.stringify(await row(page, 8, 38, 47)));
  // crossing staircases inside the lower room
  await drag(page, [5, 26], [14, 26]);
  console.log('B2 crossA row', JSON.stringify(await row(page, 26, 4, 15)));
  await drag(page, [10, 22], [10, 31]);
  console.log('B2 crossB col', JSON.stringify(await col(page, 10, 21, 32)), 'rowA', JSON.stringify(await row(page, 26, 4, 15)));
  await page.screenshot({ path: `${SHOTS}/b2-02-crossing.png` });
  console.log('B2 menu at crossing', JSON.stringify(await removeVia(page, 10, 26)));
  console.log('B2 after remove at crossing: rowA', JSON.stringify(await row(page, 26, 4, 15)), 'colB', JSON.stringify(await col(page, 10, 21, 32)));
  await page.keyboard.press('Control+z');
  console.log('B2 menu at A away from crossing', JSON.stringify(await removeVia(page, 6, 26)));
  console.log('B2 after remove A: rowA', JSON.stringify(await row(page, 26, 4, 15)), 'colB', JSON.stringify(await col(page, 10, 21, 32)));
  await page.keyboard.press('Control+z');
  console.log('B2 menu at B away from crossing', JSON.stringify(await removeVia(page, 10, 30)));
  console.log('B2 after remove B: rowA', JSON.stringify(await row(page, 26, 4, 15)), 'colB', JSON.stringify(await col(page, 10, 21, 32)));
  await page.keyboard.press('Control+z');
  // two adjacent staircases built separately, side by side, same heights
  await page.evaluate(() => {
    window.sfm.createStairs({ x: 16, y: 22 }, { x: 22, y: 22 });
    window.sfm.createStairs({ x: 16, y: 23 }, { x: 22, y: 23 });
    // and a third one, side by side but going the other way
    window.sfm.createStairs({ x: 22, y: 25 }, { x: 16, y: 25 });
  });
  console.log('B2 adj rows', JSON.stringify(await row(page, 22, 15, 23)), JSON.stringify(await row(page, 23, 15, 23)), JSON.stringify(await row(page, 24, 15, 23)), JSON.stringify(await row(page, 25, 15, 23)));
  await page.screenshot({ path: `${SHOTS}/b2-03-adjacent.png` });
  console.log('B2 adj remove at y22', JSON.stringify(await removeVia(page, 19, 22)));
  console.log('B2 adj rows after', JSON.stringify(await row(page, 22, 15, 23)), JSON.stringify(await row(page, 23, 15, 23)), JSON.stringify(await row(page, 24, 15, 23)), JSON.stringify(await row(page, 25, 15, 23)));
  await page.keyboard.press('Control+z');
  console.log('B2 adj remove at y25', JSON.stringify(await removeVia(page, 19, 25)));
  console.log('B2 adj rows after y25', JSON.stringify(await row(page, 22, 15, 23)), JSON.stringify(await row(page, 23, 15, 23)), JSON.stringify(await row(page, 24, 15, 23)), JSON.stringify(await row(page, 25, 15, 23)));
  console.log('B2 errors', JSON.stringify(errors));
});

test('B3 very long, width 4, 512 map', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, `sfm.createRoom(1,1,46,20); sfm.placePlayerStart(3,3,0); sfm.setView({zoom:14,x:10,y:10});`);
  await page.keyboard.press('s');
  await page.getByTestId('opt-stairs-more').click();
  await page.getByTestId('tool-options').getByRole('radio', { name: '4', exact: true }).click();
  await drag(page, [4, 10], [44, 10], 'b3-01-long-wide-preview.png', '');
  console.log('B3 long row', JSON.stringify(await row(page, 10, 2, 46)), await toasts(page));
  console.log('B3 rows 8..12 col 20', JSON.stringify(await col(page, 20, 6, 14)));
  await page.screenshot({ path: `${SHOTS}/b3-02-long-wide.png` });
  console.log('B3 problems', JSON.stringify(await probs(page)));
  const m = await removeVia(page, 30, 11);
  console.log('B3 remove', JSON.stringify(m), JSON.stringify(await row(page, 10, 2, 46)), JSON.stringify(await col(page, 20, 6, 14)));
  // 512 map
  const t0 = Date.now();
  await page.evaluate(() => {
    const sfm = window.sfm as unknown as Record<string, (...a: unknown[]) => unknown>;
    return (sfm as { help: (n?: string) => unknown }).help('addMap');
  }).then((h) => console.log('B3 addMap help', JSON.stringify(h).slice(0, 600)));
  console.log('B3 errors', JSON.stringify(errors), Date.now() - t0);
});

test('B4 stairs into water and a lift; things on steps; copy and paste', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(
    page,
    `sfm.createRoom(2,2,30,16); sfm.placePlayerStart(4,4,0); sfm.setWater({x:20,y:4,w:6,h:5},{depth:3}); sfm.setLift([{x:20,y:12},{x:21,y:12}]); sfm.setView({zoom:24,x:10,y:10});`,
  );
  console.log('B4 water row before', JSON.stringify(await row(page, 6, 12, 27)), 'lift row', JSON.stringify(await row(page, 12, 12, 24)));
  await drag(page, [14, 6], [23, 6], 'b4-01-water-preview.png');
  console.log('B4 water row after', JSON.stringify(await row(page, 6, 12, 27)), await toasts(page));
  await drag(page, [14, 12], [22, 12], 'b4-02-lift-preview.png');
  console.log('B4 lift row after', JSON.stringify(await row(page, 12, 12, 24)), await toasts(page));
  console.log('B4 problems', JSON.stringify(await probs(page)));
  await page.screenshot({ path: `${SHOTS}/b4-03-water-lift.png` });
  // things on steps
  await page.evaluate(() => {
    window.sfm.createStairs({ x: 5, y: 15 }, { x: 11, y: 15 });
    window.sfm.placeThing(8, 15, 'pickup_health');
    window.sfm.placeThing(9, 15, 'enemy_zombie');
  });
  console.log('B4 things', JSON.stringify(await page.evaluate(() => window.sfm.things().map((t) => [t.type, t.x, t.y]))));
  console.log('B4 menu on thing on step', JSON.stringify(await menuLabels(page)));
  await clickCell(page, 8, 15, { button: 'right' });
  console.log('B4 menu on thing on step', JSON.stringify(await menuLabels(page)));
  await page.keyboard.press('Escape');
  console.log('B4 remove on step', JSON.stringify(await removeVia(page, 7, 15)), JSON.stringify(await row(page, 15, 4, 12)));
  console.log('B4 things after', JSON.stringify(await page.evaluate(() => window.sfm.things().map((t) => [t.type, t.x, t.y]))));
  await page.keyboard.press('Control+z');
  // copy and paste: select the staircase, Ctrl+C, hover elsewhere and Ctrl+V
  await page.keyboard.press('v');
  await clickCell(page, 6, 15);
  console.log('B4 selected', await page.getByTestId('properties').locator('.panel-head h2').innerText());
  await page.getByTestId('map-canvas').focus();
  await page.keyboard.press('Control+c');
  const p = await cellPoint(page, 6, 10);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.press('Control+v');
  console.log('B4 pasted row 10', JSON.stringify(await row(page, 10, 4, 14)), 'row 9', JSON.stringify(await row(page, 9, 4, 14)), 'row 11', JSON.stringify(await row(page, 11, 4, 14)));
  await page.screenshot({ path: `${SHOTS}/b4-04-pasted.png` });
  console.log('B4 remove pasted', JSON.stringify(await removeVia(page, 8, 10)), JSON.stringify(await row(page, 10, 4, 14)));
  console.log('B4 errors', JSON.stringify(errors));
});

test('B5 reverse drags: from the high room down, and into a cut shaft', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(
    page,
    `sfm.createRoom(4,4,10,8); sfm.createRoom(19,4,8,8,{floorHeight:4}); sfm.connect({x:12,y:7},{x:20,y:7}); sfm.placePlayerStart(6,7,0); sfm.setView({zoom:30,x:20,y:20});`,
  );
  console.log('B5 row', JSON.stringify(await row(page, 7, 11, 22)));
  for (const s of [19, 20, 21, 22]) {
    const before = await row(page, 7, 11, 23);
    await drag(page, [s, 7], [13, 7], s === 20 ? 'b5-01-reverse-20.png' : undefined);
    console.log(`B5 drag ${s}->13`, JSON.stringify(await row(page, 7, 11, 23)), (await toasts(page)).split('\n').slice(-1)[0]);
    const after = await row(page, 7, 11, 23);
    if (JSON.stringify(before) !== JSON.stringify(after)) await page.keyboard.press('Control+z');
  }
  // inside the high room, drag down into the low room through the corridor (end deep in the low room)
  await drag(page, [23, 7], [8, 7], 'b5-02-reverse-long.png');
  console.log('B5 drag 23->8', JSON.stringify(await row(page, 7, 6, 25)), (await toasts(page)).split('\n').slice(-1)[0]);
  console.log('B5 errors', JSON.stringify(errors));
});

test('B6 shaft cut first, then stairs dragged inside the shaft', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(
    page,
    `sfm.createRoom(2,2,22,12); sfm.addFloor('top'); sfm.switchFloor(1); sfm.createRoom(2,2,22,12); sfm.paint([{x:10,y:8},{x:11,y:8},{x:12,y:8},{x:13,y:8},{x:14,y:8}],'floor','open'); sfm.switchFloor(0); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:28,x:20,y:20});`,
  );
  console.log('B6 f1 row', JSON.stringify(await row(page, 8, 8, 16, 1)));
  const l = await drag(page, [10, 8], [14, 8], 'b6-01-inside-shaft.png');
  console.log('B6 drag inside shaft', JSON.stringify(await row(page, 8, 8, 16, 0)), (await toasts(page)).split('\n').slice(-1)[0], l);
  await page.keyboard.press('Control+z');
  await drag(page, [10, 8], [15, 8], 'b6-02-to-past-shaft.png');
  console.log('B6 drag to past shaft', JSON.stringify(await row(page, 8, 8, 16, 0)), JSON.stringify(await row(page, 8, 8, 16, 1)));
  console.log('B6 problems', JSON.stringify(await probs(page)));
  console.log('B6 errors', JSON.stringify(errors));
});
