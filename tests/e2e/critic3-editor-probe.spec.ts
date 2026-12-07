/**
 * Critic 3 (editor) probes: not regression tests. They look at the real app, print what they find
 * and take screenshots into .agents/critic3-editor/shots. Run one at a time with -g.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { cellPoint, collectErrors, openTab } from './helpers';

const SHOTS = '.agents/critic3-editor/shots';
mkdirSync(SHOTS, { recursive: true });

async function command(page: Page, q: string) {
  await page.keyboard.press('Control+k');
  await page.getByTestId('command-input').fill(q);
  await page.keyboard.press('Enter');
}

async function pickRoom(page: Page, x: number, y: number, add = false) {
  const p = await cellPoint(page, x, y);
  if (add) await page.keyboard.down('Shift');
  await page.mouse.dblclick(p.x, p.y);
  if (add) await page.keyboard.up('Shift');
}

async function threeRooms(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Three Rooms', 'empty');
    window.sfm.createRoom(2, 2, 8, 8);
    window.sfm.createRoom(12, 2, 8, 8);
    window.sfm.createRoom(22, 2, 8, 8);
    window.sfm.placePlayerStart(3, 8, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

const shown = (page: Page, slot: string) =>
  page
    .getByTestId(`tex-grid-${slot}`)
    .locator('.tex-card')
    .evaluateAll((els) => els.map((e) => (e.querySelector('.tex-card-name') as HTMLElement).innerText));

test('P1 filters: what each button shows, and how the tab looks', async ({ page }) => {
  const errors = collectErrors(page);
  await threeRooms(page);
  await openTab(page, 'floors');
  await page.screenshot({ path: `${SHOTS}/p1-floors-tab-1600.png` });
  const side = page.locator('.sidebar, [data-testid=sidebar]').first();
  if (await side.count()) await side.screenshot({ path: `${SHOTS}/p1-floors-sidebar.png` });
  const groups = await page.locator('[data-testid^=tex-condition-], [data-testid^=tex-structure-]').evaluateAll((els) =>
    els.map((e) => ({ id: e.getAttribute('data-testid'), tip: e.getAttribute('data-tip') })),
  );
  console.log('FLOOR BUTTONS', JSON.stringify(groups));
  for (const id of ['tex-structure-ground', 'tex-structure-metal', 'tex-structure-liquid', 'tex-structure-organic', 'tex-structure-soft', 'tex-condition-damaged']) {
    await page.getByTestId(id).click();
    console.log(id, JSON.stringify(await shown(page, 'floor')));
    await page.screenshot({ path: `${SHOTS}/p1-floors-${id}.png` });
    await page.getByTestId(id).click();
  }
  // Hover a card: its tooltip.
  await page.getByTestId('tex-floor_concrete_polished').or(page.locator('[data-testid^=tex-floor_]').first()).first().hover();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${SHOTS}/p1-hover-card.png` });
  await openTab(page, 'ceilings');
  for (const id of ['tex-structure-organic', 'tex-structure-open', 'tex-structure-beams']) {
    await page.getByTestId(id).click();
    console.log('CEIL', id, JSON.stringify(await shown(page, 'ceiling')));
    await page.getByTestId(id).click();
  }
  await page.screenshot({ path: `${SHOTS}/p1-ceilings-tab-1600.png` });
  // At 1100 px.
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/p1-ceilings-tab-1100.png` });
  await openTab(page, 'floors');
  await page.screenshot({ path: `${SHOTS}/p1-floors-tab-1100.png` });
  // Floors -> Walls: are filters remembered or reset?
  await page.getByTestId('tex-condition-bloody').click();
  await openTab(page, 'walls');
  await openTab(page, 'floors');
  console.log('BLOODY KEPT AFTER TAB SWITCH', await page.getByTestId('tex-condition-bloody').getAttribute('aria-pressed'));
  console.log('ERRORS', JSON.stringify(errors));
});

test('P2 select 3 rooms, apply, undo, redo; history steps', async ({ page }) => {
  const errors = collectErrors(page);
  await threeRooms(page);
  await page.keyboard.press('v');
  await pickRoom(page, 5, 5);
  await pickRoom(page, 15, 5, true);
  await pickRoom(page, 25, 5, true);
  console.log('SUMMARY', await page.locator('.prop-summary').textContent());
  await page.screenshot({ path: `${SHOTS}/p2-three-selected.png` });
  const h0 = (await page.evaluate(() => window.sfm.history().undo)).length;
  await openTab(page, 'floors');
  await page.getByTestId('tex-floor_wood').click();
  // Did clicking a texture card change the selection or the tool?
  console.log('TOOL AFTER CARD', await page.evaluate(() => window.sfm.getView()), 'SEL', await page.locator('.prop-summary').textContent().catch(() => null));
  const apply = page.getByTestId('tex-apply-rooms');
  console.log('APPLY ENABLED', await apply.isEnabled());
  await apply.click();
  const floors = () => page.evaluate(() => [5, 15, 25].map((x) => window.sfm.getCell(x, 5)!.floor));
  console.log('AFTER APPLY', await floors());
  const h1 = await page.evaluate(() => window.sfm.history().undo);
  console.log('STEPS ADDED', h1.length - h0, h1.at(-1));
  await page.keyboard.press('Control+z');
  console.log('AFTER UNDO', await floors());
  await page.keyboard.press('Control+y');
  console.log('AFTER REDO (Ctrl+Y)', await floors());
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  console.log('AFTER REDO (Ctrl+Shift+Z)', await floors());
  await page.screenshot({ path: `${SHOTS}/p2-applied.png` });
  // Ceilings via the card's right-click menu.
  await openTab(page, 'ceilings');
  await page.getByTestId('tex-ceil_wood').click({ button: 'right' });
  await page.screenshot({ path: `${SHOTS}/p2-ceiling-card-menu.png` });
  await page.getByRole('menuitem', { name: 'Apply to the selected rooms' }).click();
  console.log('CEILINGS', await page.evaluate(() => [5, 15, 25].map((x) => window.sfm.getCell(x, 5)!.ceiling)));
  // Apply again: same texture. Does it add an empty undo step?
  const h2 = (await page.evaluate(() => window.sfm.history().undo)).length;
  await page.getByTestId('tex-ceil_wood').click();
  await page.getByTestId('tex-apply-rooms').click();
  const h3 = (await page.evaluate(() => window.sfm.history().undo)).length;
  console.log('SAME AGAIN ADDS STEPS', h3 - h2, 'dirty', await page.evaluate(() => window.sfm.isDirty()));
  const toasts = await page.getByTestId('toasts').innerText().catch(() => '');
  console.log('TOASTS', JSON.stringify(toasts));
  console.log('ERRORS', JSON.stringify(errors));
});

test('P3 right-click menu: add this room, restyle, reset', async ({ page }) => {
  const errors = collectErrors(page);
  await threeRooms(page);
  await page.keyboard.press('v');
  await pickRoom(page, 5, 5);
  const p = await cellPoint(page, 15, 5);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.screenshot({ path: `${SHOTS}/p3-map-menu.png` });
  const items = await page.getByRole('menuitem').allInnerTexts();
  console.log('MENU (select tool, right-click other room)', JSON.stringify(items));
  await page.getByRole('menuitem', { name: /Add this room to the selection/ }).click();
  console.log('SUMMARY', await page.locator('.prop-summary').textContent());
  // Right-click inside the selection.
  const q = await cellPoint(page, 5, 5);
  await page.mouse.click(q.x, q.y, { button: 'right' });
  console.log('MENU in selection', JSON.stringify(await page.getByRole('menuitem').allInnerTexts()));
  await page.keyboard.press('Escape');
  // Properties panel with 2 rooms.
  await page.screenshot({ path: `${SHOTS}/p3-properties-two-rooms.png` });
  await page.getByTestId('prop-restyle').click();
  await page.screenshot({ path: `${SHOTS}/p3-restyle-dialog.png` });
  console.log('RESTYLE TEXT', await page.getByTestId('restyle-dialog').innerText());
  await page.keyboard.press('Escape');
  // With the Room tool active (not Select): right-click.
  await page.keyboard.press('r');
  await page.mouse.click(p.x, p.y, { button: 'right' });
  console.log('MENU (room tool)', JSON.stringify(await page.getByRole('menuitem').allInnerTexts().catch(() => [])));
  await page.keyboard.press('Escape');
  console.log('ERRORS', JSON.stringify(errors));
});

test('P4 replace everywhere: maps, storeys, undo, redo, none', async ({ page }) => {
  const errors = collectErrors(page);
  await threeRooms(page);
  const ids = await page.evaluate(() => {
    const first = window.sfm.getLevel()!.id;
    const second = window.sfm.addMap('empty', 'Second');
    window.sfm.switchMap(second);
    window.sfm.createRoom(4, 4, 6, 6);
    window.sfm.paint([5, 6, 7, 8].flatMap((x) => [5, 6, 7, 8].map((y) => ({ x, y }))), 'floor', 'floor_wood');
    const third = window.sfm.addMap('empty', 'Third (empty)');
    window.sfm.switchMap(first);
    window.sfm.paint([{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 3, y: 4 }, { x: 4, y: 4 }], 'floor', 'floor_wood');
    return { first, second, third };
  });
  const count = (tex: string) =>
    page.evaluate(
      (t) => window.sfm.getProject()!.levels.map((l) => l.floors.flatMap((f) => f.cells).filter((c) => c.kind === 'floor' && c.floor === t).length),
      tex,
    );
  console.log('WOOD before', await count('floor_wood'));
  await openTab(page, 'floors');
  await page.getByTestId('tex-replace-all').click();
  await page.screenshot({ path: `${SHOTS}/p4-replace-dialog.png` });
  console.log('FROM OPTIONS', JSON.stringify(await page.getByTestId('replace-texture-from').locator('option').allInnerTexts()));
  await page.getByTestId('replace-texture-where').selectOption('all');
  console.log('FROM OPTIONS (all maps)', JSON.stringify(await page.getByTestId('replace-texture-from').locator('option').allInnerTexts()));
  await page.getByTestId('replace-texture-from').selectOption('floor_wood');
  await page.getByTestId('replace-texture-to').click();
  await page.screenshot({ path: `${SHOTS}/p4-replace-picker.png` });
  await page.getByTestId('tex-option-floor_stone').click();
  await page.screenshot({ path: `${SHOTS}/p4-replace-ready.png` });
  await page.getByTestId('replace-texture-go').click();
  console.log('WOOD after', await count('floor_wood'), 'STONE', await count('floor_stone'));
  console.log('UNDO TOP', (await page.evaluate(() => window.sfm.history().undo)).at(-1));
  console.log('TOASTS', JSON.stringify(await page.getByTestId('toasts').innerText().catch(() => '')));
  await page.keyboard.press('Control+z');
  console.log('WOOD after undo', await count('floor_wood'));
  await page.keyboard.press('Control+y');
  console.log('WOOD after redo', await count('floor_wood'));
  // On the empty map: the dialog says so.
  await page.evaluate((m) => window.sfm.switchMap(m), ids.third);
  await page.getByTestId('tex-replace-all').click();
  await page.screenshot({ path: `${SHOTS}/p4-replace-empty-map.png` });
  console.log('EMPTY MAP', await page.getByTestId('replace-texture-dialog').innerText());
  console.log('GO enabled', await page.getByTestId('replace-texture-go').isEnabled());
  await page.keyboard.press('Escape');
  console.log('ERRORS', JSON.stringify(errors));
});
