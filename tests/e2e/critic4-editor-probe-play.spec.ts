/**
 * Critic 4 (editor) probes: stairs in play. Walking with the keys, enemies on the stairs, the floor-2 eraser.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors } from './helpers';

const SHOTS = '.agents/critic4-editor/shots';

async function drag(page: Page, from: [number, number], to: [number, number], tool = 's') {
  if (tool) await page.keyboard.press(tool);
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.mouse.up();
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

type S = { x: number; y: number; z: number; floor: number };
async function walk(page: Page, angle: number, done: (s: S) => boolean, ms = 12_000): Promise<S & { ok: boolean }> {
  await page.evaluate((a) => window.sfm.play.face(a), angle);
  await page.keyboard.down('w');
  const t0 = Date.now();
  let s: S = await page.evaluate(() => window.sfm.play.state()!);
  while (Date.now() - t0 < ms) {
    s = await page.evaluate(() => {
      const q = window.sfm.play.state()!;
      return { x: q.x, y: q.y, z: q.z, floor: q.floor };
    });
    if (done(s)) break;
    await page.waitForTimeout(100);
  }
  await page.keyboard.up('w');
  return { ...s, ok: done(s) };
}

async function startPlay(page: Page) {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.state()?.frames)) ?? 0).toBeGreaterThan(5);
}

test('PL1 walk up and down stairs drawn between two rooms', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(
    page,
    `sfm.createRoom(4,4,10,8); sfm.createRoom(19,4,8,8,{floorHeight:4}); sfm.connect({x:12,y:7},{x:20,y:7}); sfm.placePlayerStart(6,7,0); sfm.setView({zoom:30,x:20,y:20});`,
  );
  await drag(page, [13, 7], [19, 7]);
  await startPlay(page);
  await page.evaluate(() => window.sfm.play.teleport(8.5, 7.5, 0));
  const up = await walk(page, 0, (s) => s.x > 22 && s.z >= 3.9);
  console.log('PL1 up', JSON.stringify(up));
  await page.screenshot({ path: `${SHOTS}/pl1-up.png` });
  const down = await walk(page, 180, (s) => s.x < 9 && s.z <= 0.1);
  console.log('PL1 down', JSON.stringify(down));
  await page.evaluate(() => window.sfm.play.stop());
  console.log('PL1 errors', JSON.stringify(errors));
});

test('PL2 two storeys, tall 2-wide stairs, walk; floor 2 eraser on the opening then walk again', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(
    page,
    `sfm.createRoom(2,2,22,12); sfm.addFloor('top'); sfm.switchFloor(1); sfm.createRoom(2,2,22,12); sfm.switchFloor(0); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:28,x:20,y:20});`,
  );
  await page.keyboard.press('s');
  await page.getByTestId('opt-stairs-more').click();
  await page.getByTestId('tool-options').getByRole('radio', { name: 'Tall' }).click();
  await page.getByTestId('tool-options').getByRole('radio', { name: '2', exact: true }).click();
  await drag(page, [5, 8], [12, 8], '');
  const rows = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    const r = (f: number, y: number) => Array.from({ length: 12 }, (_, i) => { const c = l.floors[f].cells[y * l.floors[f].width + 3 + i]; return c.kind === 'floor' ? (c.floor === 'open' ? 'o' : c.floorHeight) : c.kind; });
    return { f0y8: r(0, 8), f0y9: r(0, 9), f1y8: r(1, 8), f1y9: r(1, 9) };
  });
  console.log('PL2 rows', JSON.stringify(rows));
  console.log('PL2 problems', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => p.id))));
  await startPlay(page);
  await page.evaluate(() => window.sfm.play.teleport(3.5, 8.5, 0));
  const up = await walk(page, 0, (s) => s.floor === 1 && s.x > 14);
  console.log('PL2 up', JSON.stringify(up));
  const down = await walk(page, 180, (s) => s.floor === 0 && s.x < 4.5 && s.z < 0.1);
  console.log('PL2 down', JSON.stringify(down));
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  // Floor 2: the right-click eraser on the opening over the stairs
  await page.evaluate(() => window.sfm.switchFloor(1));
  await page.getByTestId('right-erase').click();
  await clickCell(page, 9, 8, { button: 'right' });
  await clickCell(page, 9, 9, { button: 'right' });
  await page.getByTestId('right-erase').click();
  await page.screenshot({ path: `${SHOTS}/pl2-floor2-after-right-erase.png` });
  const cells = await page.evaluate(() => [window.sfm.getCell(9, 8), window.sfm.getCell(9, 9)]);
  console.log('PL2 floor2 erased cells', JSON.stringify(cells));
  console.log('PL2 problems after', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.id}: ${p.message}`))));
  await page.evaluate(() => window.sfm.switchFloor(0));
  await startPlay(page);
  await page.evaluate(() => window.sfm.play.teleport(3.5, 8.5, 0));
  const up2 = await walk(page, 0, (s) => s.floor === 1 && s.x > 14);
  console.log('PL2 up after floor-2 erase', JSON.stringify(up2));
  await page.screenshot({ path: `${SHOTS}/pl2-play-after-erase.png` });
  await page.evaluate(() => window.sfm.play.stop());
  console.log('PL2 errors', JSON.stringify(errors));
});

test('PL3 enemies climb the stairs: down from floor 2 to the player, and up', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(
    page,
    `sfm.createRoom(2,2,22,12); sfm.addFloor('top'); sfm.switchFloor(1); sfm.createRoom(2,2,22,12); sfm.placeThing(20,4,'enemy_zombie'); sfm.switchFloor(0); sfm.placePlayerStart(4,4,0); sfm.setView({zoom:28,x:20,y:20});`,
  );
  await drag(page, [4, 8], [15, 8]);
  await startPlay(page);
  const trace = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(3.5, 10.5, 0);
    const e0 = p.state()!.enemies[0];
    const nav = p.navDistance(e0.x, e0.y, e0.z);
    p.wakeAll();
    const out: string[] = [`nav ${nav} start ${e0.x.toFixed(1)},${e0.y.toFixed(1)},${e0.z.toFixed(1)}`];
    for (let i = 0; i < 40; i++) {
      p.setCondition(100, 100);
      const s = p.simulate({}, 0.5);
      const e = s.enemies[0];
      out.push(`${(i * 0.5 + 0.5).toFixed(1)}s ${e.x.toFixed(1)},${e.y.toFixed(1)},z${e.z.toFixed(1)} ${e.mode}`);
      if (e.z < 0.5 && Math.hypot(e.x - s.x, e.y - s.y) < 3) break;
    }
    return out;
  });
  console.log('PL3 down', JSON.stringify(trace));
  // and up: player on floor 2, enemy on the ground floor
  const trace2 = await page.evaluate(() => {
    const p = window.sfm.play;
    p.restart();
    p.holdTime(true);
    const e0 = p.state()!.enemies[0];
    p.moveEnemy(e0.id, 4.5, 10.5, 0);
    p.teleport(20.5, 10.5, 1);
    const s0 = p.state()!;
    const nav = p.navDistance(4.5, 10.5, 0);
    p.wakeAll();
    const out: string[] = [`nav ${nav} player z ${s0.z} floor ${s0.floor}`];
    for (let i = 0; i < 40; i++) {
      p.setCondition(100, 100);
      p.teleport(20.5, 10.5, 1);
      const s = p.simulate({}, 0.5);
      const e = s.enemies[0];
      out.push(`${(i * 0.5 + 0.5).toFixed(1)}s ${e.x.toFixed(1)},${e.y.toFixed(1)},z${e.z.toFixed(1)} ${e.mode}`);
      if (e.z > 9.5) break;
    }
    return out;
  });
  console.log('PL3 up', JSON.stringify(trace2));
  await page.evaluate(() => window.sfm.play.stop());
  console.log('PL3 errors', JSON.stringify(errors));
});
