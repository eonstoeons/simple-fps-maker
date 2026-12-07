/**
 * Critic 5 (editor) probes, EDT-39 and EDT-45: the Level Exit and the player start, by hand (Player Start tool,
 * Level Exit tool, dragging, right-click, Del), the map check, Playtest; a two-map game played to the end; the
 * exit texts (Properties, Fix it). Script calls only read the map or the game, set the view, or move in Playtest.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors, dragCells, newProject, openTab } from './helpers';

const SHOTS = '.agents/critic5-editor/shots';

async function fresh(page: Page, name: string, zoom = 28) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, 'empty');
  await page.evaluate((z) => window.sfm.setView({ zoom: z, x: 20, y: 20 }), zoom);
  await roomByHand(page);
}

async function roomByHand(page: Page) {
  await page.keyboard.press('r');
  const a = await cellPoint(page, 3, 3);
  const b = await cellPoint(page, 22, 12);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
}

const things = (page: Page) => page.evaluate(() => window.sfm.getLevel()!.floors.flatMap((f) => f.things.map((t) => `${t.type}@${t.x},${t.y}`)));
const lastToast = (page: Page) =>
  page.evaluate(() => {
    const all = document.querySelectorAll('[data-testid="toasts"] .toast');
    return all.length ? (all[all.length - 1] as HTMLElement).innerText : '';
  });
const problems = (page: Page) => page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}: ${p.message} | ${p.hint ?? ''}`));

test('XS1 an exit on the start: refused by the tool; dragged onto it, the map check warns; the start shows on top; right-click and Del take the exit, not the start', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fresh(page, 'Exit on start');
  await page.keyboard.press('p');
  await clickCell(page, 6, 7);
  await page.keyboard.press('x');
  await clickCell(page, 6, 7);
  const refused = await lastToast(page);
  console.log('XS1 refused', JSON.stringify(refused), JSON.stringify(await things(page)));
  expect(refused).toContain('The player starts here');
  await clickCell(page, 14, 7);
  expect(await things(page)).toEqual(['player_start@6.5,7.5', 'exit@14.5,7.5']);
  // the owner drags the exit onto the start with the Select tool
  await page.keyboard.press('v');
  await dragCells(page, [14, 7], [6, 7]);
  const t1 = await things(page);
  const p1 = await problems(page);
  console.log('XS1 dragged', JSON.stringify(t1), JSON.stringify(p1));
  await page.screenshot({ path: `${SHOTS}/xs1-exit-dragged-onto-start.png` });
  expect(p1.some((p) => p.includes('exit-at-start'))).toBe(true);
  // the Problems tab shows it
  const panel = await page.locator('body').innerText();
  console.log('XS1 problems panel shows it', /right where the player starts/.test(panel));
  // right-click on that cell: what is offered?
  await clickCell(page, 6, 7, { button: 'right' });
  const items = await page.locator('.context-menu [role="menuitem"]').allInnerTexts();
  console.log('XS1 menu on the shared cell', JSON.stringify(items.slice(0, 6)));
  await page.keyboard.press('Escape');
  // Select (click) and Del: which one goes?
  await clickCell(page, 6, 7);
  const sel = await page.getByTestId('properties').locator('.panel-head h2').innerText().catch(() => '?');
  await page.getByTestId('map-canvas').focus();
  await page.keyboard.press('Delete');
  const t2 = await things(page);
  console.log('XS1 selected', JSON.stringify(sel), 'after Del', JSON.stringify(t2));
  await page.keyboard.press('Control+z');
  expect(items.some((l) => /^Delete level exit/.test(l)), 'the menu lets the owner delete the exit').toBe(true);
  expect(errors).toEqual([]);
});

test('XS2 the Player Start tool clicked onto an exit: warned before Play; Play with the warning', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Start on exit');
  await page.keyboard.press('x');
  await clickCell(page, 10, 7);
  await page.keyboard.press('p');
  await clickCell(page, 10, 7);
  const t = await things(page);
  const p = await problems(page);
  console.log('XS2', JSON.stringify(t), JSON.stringify(p), JSON.stringify(await lastToast(page)));
  await page.screenshot({ path: `${SHOTS}/xs2-start-onto-exit.png` });
  await page.getByTestId('play-button').click();
  await page.waitForTimeout(1500);
  const notice = await page.getByRole('dialog').allInnerTexts().catch(() => []);
  const done = await page.getByTestId('play-done').isVisible().catch(() => false);
  console.log('XS2 play', JSON.stringify({ notice: notice.map((n) => n.slice(0, 200)), done }));
  await page.screenshot({ path: `${SHOTS}/xs2-play.png` });
  // Adapted (FXA): the fix for this probe's finding (EDT-46, XS2) is that the Player Start tool refuses a cell with
  // an exit and says why, so there is no start on the exit to warn about: the map cannot end at 0:00.
  expect(t.some((x) => x.startsWith('player_start@10.5,7.5')), 'no player start on the exit').toBe(false);
  expect(t).toContain('exit@10.5,7.5');
  expect(JSON.stringify(await lastToast(page))).toContain('A Level Exit is here');
  expect(p.some((q) => q.includes('exit-at-start')) || p.some((q) => q.includes('no-start'))).toBe(true);
  expect(errors).toEqual([]);
});

test('XS3 two maps in the Maps list, exits placed by hand: Play map 1, walk to its exit, Next, map 2, walk to its exit, the end', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await fresh(page, 'Two maps');
  await page.keyboard.press('p');
  await clickCell(page, 5, 7);
  await page.keyboard.press('x');
  await clickCell(page, 14, 7);
  // Map 2 from the Maps tab, its own room, start and exit by hand
  await openTab(page, 'maps');
  await page.getByTestId('add-map').click();
  await page.getByTestId('new-map-dialog').getByTestId('template-empty').click();
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('map-row')).toHaveCount(2);
  await page.evaluate(() => window.sfm.setView({ zoom: 28, x: 20, y: 20 }));
  await roomByHand(page);
  await page.keyboard.press('p');
  await clickCell(page, 5, 9);
  await page.keyboard.press('x');
  await clickCell(page, 12, 9);
  // Exit properties text
  await page.keyboard.press('v');
  await clickCell(page, 12, 9);
  const exitText = await page.getByTestId('properties').innerText();
  console.log('XS3 exit properties', JSON.stringify(exitText.slice(0, 400)));
  expect(exitText).toContain('next episode in a campaign');
  expect(exitText).not.toContain('Maps list');
  // back to map 1, Play
  await page.getByTestId('map-row').first().click();
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.levels.findIndex((l) => l.id === window.sfm.getLevel()!.id))).toBe(0);
  await page.getByTestId('play-button').click();
  const run = async () => {
    for (let i = 0; i < 20; i++) {
      const sc = await page.evaluate(() => window.sfm.shell.screen());
      if (sc === 'play' && (await page.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2))) return;
      if (sc === 'episode-done') await page.getByTestId('episode-done-go').click();
      else if (sc && sc !== 'play') await page.evaluate(() => window.sfm.shell.skipStory());
      await page.waitForTimeout(300);
    }
  };
  await run();
  await page.evaluate(() => window.sfm.play.face(0));
  await page.keyboard.down('w');
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.up('w');
  const first = await page.getByTestId('play-done').innerText();
  console.log('XS3 map 1 done', JSON.stringify(first.slice(0, 200)));
  await page.screenshot({ path: `${SHOTS}/xs3-map1-done.png` });
  await page.getByTestId('play-next').click();
  await run();
  const at = await page.evaluate(() => window.sfm.shell.position()?.levelId);
  const second = await page.evaluate(() => window.sfm.getProject()!.levels[1].id);
  expect(at).toBe(second);
  await page.evaluate(() => window.sfm.play.face(0));
  await page.keyboard.down('w');
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.up('w');
  const end = await page.getByTestId('play-done').innerText();
  console.log('XS3 map 2 done', JSON.stringify(end.slice(0, 200)));
  await page.screenshot({ path: `${SHOTS}/xs3-the-end.png` });
  expect(end).toMatch(/finished the game/i);
  await page.getByTestId('play-done-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});

test('XS4 Fix it for "No exit" places one; the failure text names the Level Exit tool (not the Objects tab)', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Fix it exit');
  await page.keyboard.press('p');
  await clickCell(page, 5, 7);
  const tab = page.getByTestId('bottom-tab-problems');
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  const fix = page.getByRole('button', { name: /Fix it/ });
  console.log('XS4 fix buttons', await fix.count());
  await fix.last().click();
  console.log('XS4 things', JSON.stringify(await things(page)), JSON.stringify(await lastToast(page)));
  expect((await things(page)).filter((t) => t.startsWith('exit@')).length).toBe(1);
  expect(errors).toEqual([]);
});
