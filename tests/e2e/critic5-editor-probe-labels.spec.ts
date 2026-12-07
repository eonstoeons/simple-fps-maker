/**
 * Critic 5 (editor) probes, EDT-44 and EDT-45: the stairs preview label near the map view's edges; the Floors and
 * Ceilings filters; Game settings Esc / Ctrl+Z / Ctrl+Y. Script calls only read state or set the view.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors, newProject, openTab } from './helpers';

const SHOTS = '.agents/critic5-editor/shots';

async function fresh(page: Page, name: string, template: 'empty' | 'starter-room' = 'empty') {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, template);
}

/** The label box drawn by drawGhost: dark rows of pixels in the canvas near where a label should be. */
async function canvasBox(page: Page) {
  return (await page.getByTestId('map-canvas').boundingBox())!;
}

test('L1 the stairs preview label stays inside the map view at the right edge, the bottom edge and the bottom-right corner', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Labels');
  await page.evaluate(() => window.sfm.setView({ zoom: 24, x: 20, y: 20 }));
  const box = await canvasBox(page);
  const v = await page.evaluate(() => window.sfm.getView());
  // cells near the right and bottom edges of the view
  const cols = Math.floor((box.width - v.x) / v.zoom) - 1;
  const rows = Math.floor((box.height - v.y) / v.zoom) - 1;
  console.log('L1 view cells', cols, rows, JSON.stringify(box));
  // a room filling the view, by hand
  await page.keyboard.press('r');
  let a = await cellPoint(page, 1, 1);
  let b = await cellPoint(page, Math.min(cols, 47), Math.min(rows, 47));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  const cases = [
    { name: 'right', from: [cols - 9, 5], to: [cols - 1, 5] },
    { name: 'bottom', from: [5, rows - 9], to: [5, rows - 1] },
    { name: 'corner', from: [cols - 9, rows - 1], to: [cols - 1, rows - 1] },
    { name: 'short-right', from: [cols - 2, 6], to: [cols - 1, 6] },
  ];
  await page.keyboard.press('s');
  for (const c of cases) {
    a = await cellPoint(page, c.from[0], c.from[1]);
    b = await cellPoint(page, c.to[0], c.to[1]);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.waitForTimeout(100);
    await page.getByTestId('map-canvas').screenshot({ path: `${SHOTS}/l1-label-${c.name}.png` });
    // Esc cancels the drag (nothing built)
    await page.keyboard.press('Escape');
    await page.mouse.up();
  }
  expect(errors).toEqual([]);
});

test('L2 Floors and Ceilings filters: Damaged has no Opening; Glass Floor Panels under Glass, not Metal; Gold Mosaic Ceiling under Panels & tiles, not Plaster', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fresh(page, 'Filters', 'starter-room');
  const names = async (slot: 'floor' | 'ceiling') =>
    page
      .getByTestId(`tex-grid-${slot}`)
      .locator('.tex-card')
      .evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim()));
  await openTab(page, 'floors');
  const buttons = await page.locator('[data-testid^="tex-condition-"], [data-testid^="tex-structure-"]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-testid')}=${(e.textContent ?? '').trim()}`));
  console.log('L2 floor filter buttons', JSON.stringify(buttons));
  const shown: Record<string, string[]> = {};
  for (const b of buttons.map((x) => x.split('=')[0])) {
    await page.getByTestId(b).click();
    shown[b] = await names('floor');
    await page.getByTestId(b).click();
  }
  const has = (k: string, re: RegExp) => Object.entries(shown).filter(([b, n]) => b.includes(k) && n.some((x) => re.test(x))).map(([b]) => b);
  console.log('L2 where is Opening', JSON.stringify(Object.entries(shown).filter(([, n]) => n.some((x) => /^Opening/.test(x))).map(([b]) => b)));
  console.log('L2 where is Glass Floor Panels', JSON.stringify(Object.entries(shown).filter(([, n]) => n.some((x) => /Glass Floor Panels/.test(x))).map(([b]) => b)));
  expect(has('condition', /^Opening/), 'no condition lists the Opening').toEqual([]);
  expect(has('metal', /Glass Floor Panels/), 'Glass Floor Panels not under Metal').toEqual([]);
  expect(has('glass', /Glass Floor Panels/).length, 'Glass Floor Panels under Glass').toBe(1);
  await openTab(page, 'ceilings');
  const cb = await page.locator('[data-testid^="tex-condition-"], [data-testid^="tex-structure-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
  const cshown: Record<string, string[]> = {};
  for (const b of cb) {
    await page.getByTestId(b).click();
    cshown[b] = await names('ceiling');
    await page.getByTestId(b).click();
  }
  const mosaic = Object.entries(cshown).filter(([, n]) => n.some((x) => /Gold Mosaic/.test(x))).map(([b]) => b);
  console.log('L2 where is Gold Mosaic Ceiling', JSON.stringify(mosaic));
  expect(mosaic.some((b) => /plaster/.test(b))).toBe(false);
  expect(mosaic.some((b) => /panels/.test(b))).toBe(true);
  // Every floor texture with "glass" in its name: is it under Glass?
  const glassy = [...new Set(Object.values(shown).flat().filter((n) => /glass/i.test(n)))];
  const underGlass = Object.entries(shown).find(([b]) => /glass/.test(b))?.[1] ?? [];
  console.log('L2 glassy floors', JSON.stringify(glassy), 'not under Glass', JSON.stringify(glassy.filter((g) => !underGlass.includes(g))));
  expect(errors).toEqual([]);
});

async function openWeapons(page: Page) {
  await openTab(page, 'weapons');
  await page.getByTestId('sidebar').getByRole('button', { name: 'Game settings' }).click();
  await page.getByTestId('game-settings-tabs').getByRole('radio', { name: 'Weapons' }).click();
  await expect(page.getByTestId('gs-weapons')).toBeVisible();
}

const pistol = (page: Page) => page.evaluate(() => (window.sfm.gameSettings().weapons as Record<string, { damage: number }>).pistol?.damage);

test('G1 Game settings: Esc in a number box puts it back, the next Esc closes; Tab keeps a typed number; Ctrl+Z / Ctrl+Y undo and redo one change at a time; Ctrl+Z in a box undoes typing only', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await fresh(page, 'Settings keys', 'starter-room');
  await openWeapons(page);
  const damage = page.getByTestId('gs-weapon-pistol-damage').locator('input').or(page.getByTestId('gs-weapon-pistol-damage')).first();
  const was = await damage.inputValue();
  const d0 = await pistol(page);
  // Esc: number back, dialog open; second Esc closes
  await damage.fill('77');
  await damage.press('Escape');
  await expect(damage).toHaveValue(was);
  await expect(page.getByTestId('gs-weapons')).toBeVisible();
  expect(await pistol(page)).toBe(d0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('gs-weapons')).toHaveCount(0);
  expect(await pistol(page)).toBe(d0);
  // Tab keeps it
  await openWeapons(page);
  await damage.fill('33');
  await damage.press('Tab');
  await expect.poll(() => pistol(page)).toBe(33);
  // two changes: the damage, then the Start tick of the shotgun; one Ctrl+Z undoes only the tick
  await page.getByTestId('gs-weapons-search').fill('shotgun');
  const tick = page.getByTestId('gs-weapon-shotgun-start');
  const ticked = await tick.isChecked();
  await tick.click();
  await expect(tick).toBeChecked({ checked: !ticked });
  await page.keyboard.press('Control+z');
  await expect(tick).toBeChecked({ checked: ticked });
  expect(await pistol(page), 'one Ctrl+Z undid one change').toBe(33);
  await page.keyboard.press('Control+y');
  await expect(tick).toBeChecked({ checked: !ticked });
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(() => pistol(page)).toBe(d0);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => pistol(page)).toBe(33);
  // Ctrl+Z while typing in the damage box: undoes typing, not a setting
  await page.getByTestId('gs-weapons-search').fill('');
  await damage.click();
  await damage.fill('44');
  await page.keyboard.press('Control+z');
  const inBox = await damage.inputValue();
  console.log('G1 box after Ctrl+Z while typing', inBox, 'tick', await tick.isChecked().catch(() => '?'), 'pistol', await pistol(page));
  expect(inBox, 'Ctrl+Z in the box undid the typing').toBe('33');
  expect(await pistol(page), 'and no setting').toBe(33);
  await damage.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('gs-weapons')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('G2 Game settings opened right after a map edit, nothing changed in it: what does Ctrl+Z undo?', async ({ page }) => {
  const errors = collectErrors(page);
  await fresh(page, 'Settings undo map', 'starter-room');
  await page.evaluate(() => window.sfm.setView({ zoom: 24, x: 20, y: 20 }));
  const before = await page.evaluate(() => window.sfm.getLevel()!.floors[0].cells.filter((c) => c.kind === 'wall').length);
  // a wall painted by hand
  await page.keyboard.press('b');
  const a = await cellPoint(page, 6, 6);
  await page.mouse.click(a.x, a.y);
  const painted = await page.evaluate(() => window.sfm.getLevel()!.floors[0].cells.filter((c) => c.kind === 'wall').length);
  await openWeapons(page);
  await page.keyboard.press('Control+z');
  const after = await page.evaluate(() => window.sfm.getLevel()!.floors[0].cells.filter((c) => c.kind === 'wall').length);
  const said = await page.evaluate(() => {
    const all = document.querySelectorAll('[data-testid="toasts"] .toast');
    return all.length ? (all[all.length - 1] as HTMLElement).innerText : '';
  });
  console.log('G2 walls', JSON.stringify({ before, painted, afterCtrlZInSettings: after, said }));
  await page.screenshot({ path: `${SHOTS}/g2-ctrl-z-in-settings.png` });
  expect(errors).toEqual([]);
});

test('L3 a long "Too short" label on a smaller window (1100 x 760), the drag ending near the right of the view', async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1100, height: 760 });
  await fresh(page, 'Long label');
  await page.evaluate(() => window.sfm.setView({ zoom: 24, x: 20, y: 20 }));
  const box = await canvasBox(page);
  const cols = Math.floor((box.width - 20) / 24) - 1;
  console.log('L3 canvas', JSON.stringify(box), 'cols', cols);
  await page.keyboard.press('r');
  let a = await cellPoint(page, 1, 1);
  let b = await cellPoint(page, cols, 14);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  // a platform 4 high by the east wall (Select + PgUp x4), stairs from the cell before it onto it: too short
  await page.keyboard.press('v');
  a = await cellPoint(page, cols - 3, 3);
  b = await cellPoint(page, cols - 1, 12);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  await page.getByTestId('map-canvas').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageUp');
  // a raised block at x 2..4 by the west wall too: from x 5 to x 4 is "no floor behind"? (no: x 6.. is free) so use the west wall: x 1 is wall
  await page.keyboard.press('s');
  a = await cellPoint(page, cols - 4, 7);
  b = await cellPoint(page, cols - 3, 7);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.waitForTimeout(100);
  await page.getByTestId('map-canvas').screenshot({ path: `${SHOTS}/l3-long-label-right.png` });
  await page.mouse.up();
  expect(errors).toEqual([]);
});
