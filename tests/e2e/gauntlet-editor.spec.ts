/**
 * The editor never loses work and never gets stuck: unsaved drawings ask before
 * they are thrown away, typing is kept on Esc, Ctrl+S and tab close, "Pick doors"
 * and "Drag an area on the map" end cleanly, keys work after a switch or slider,
 * +/− on mixed values, Esc in name boxes and menus, paste and drag onto walls,
 * and the layout at in-between window sizes.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cell, cellPoint, clickCell, collectErrors, dragCells, newProject, openTab, problemIds } from './helpers';

async function start(page: Page, name = 'Editor Gauntlet') {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, 'starter-room');
}

async function command(page: Page, q: string) {
  await page.keyboard.press('Control+k');
  await page.getByTestId('command-input').fill(q);
  await page.keyboard.press('Enter');
}

const title = (page: Page) => page.getByTestId('properties').locator('.panel-head h2');
const artCount = (page: Page) => page.evaluate(() => window.sfm.art().length);

/** A few strokes in the pixel art maker. */
async function drawStrokes(page: Page) {
  const box = (await page.getByTestId('pa-canvas').boundingBox())!;
  for (let i = 0; i < 3; i++) {
    await page.mouse.move(box.x + 40, box.y + 40 + i * 30);
    await page.mouse.down();
    await page.mouse.move(box.x + 300, box.y + 60 + i * 30, { steps: 8 });
    await page.mouse.up();
  }
}

// ---------------------------------------------------------------- EDT-26: no Ctrl+O / Ctrl+N under a drawing window

test('EDT-26: Ctrl+O and Ctrl+N do nothing while a drawing window is open (the project stays open under it)', async ({ page }) => {
  await start(page);
  await command(page, 'draw a sprite');
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  await drawStrokes(page);
  await page.keyboard.press('Control+o');
  await page.keyboard.press('Control+n');
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect(page.getByTestId('home')).toBeHidden();
  expect(await page.evaluate(() => !!window.sfm.getProject())).toBe(true);
});

// ---------------------------------------------------------------- the pixel art maker asks first

test('pixel art maker: Esc, a click outside and Cancel ask before a drawing is thrown away', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  const before = await artCount(page);
  await command(page, 'draw a sprite');
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  await drawStrokes(page);
  // Esc asks.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  await expect(page.getByTestId('pa-closing')).toBeVisible();
  // Esc again keeps asking; it never throws the drawing away.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pa-closing')).toBeVisible();
  await page.getByTestId('pa-keep').click();
  await expect(page.getByTestId('pa-closing')).toBeHidden();
  // A click just outside the window asks too.
  const dlg = (await page.getByTestId('pixel-art').boundingBox())!;
  await page.mouse.click(dlg.x - 10, dlg.y + 50);
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  await expect(page.getByTestId('pa-closing')).toBeVisible();
  await page.getByTestId('pa-keep').click();
  // So does Cancel; Discard really closes, adding nothing.
  await page.getByTestId('pa-cancel').click();
  await expect(page.getByTestId('pa-closing')).toBeVisible();
  expect(await artCount(page)).toBe(before);
  await page.getByTestId('pa-discard').click();
  await expect(page.getByTestId('pixel-art')).toBeHidden();
  expect(await artCount(page)).toBe(before);
  expect(errors).toEqual([]);
});

test('pixel art maker: Save in the question keeps the drawing; with nothing drawn Esc just closes', async ({ page }) => {
  await start(page);
  const before = await artCount(page);
  await command(page, 'draw a texture');
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pixel-art')).toBeHidden();
  await command(page, 'draw a texture');
  await drawStrokes(page);
  await page.keyboard.press('Escape');
  await page.getByTestId('pa-save-close').click();
  await expect(page.getByTestId('pixel-art')).toBeHidden();
  expect(await artCount(page)).toBe(before + 1);
});

// ---------------------------------------------------------------- typing is kept

test('a story window closed with Esc or a click outside keeps the words being typed', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await openTab(page, 'story');
  const docs = () =>
    page.evaluate(() =>
      window.sfm
        .getProject()!
        .story.documents.map((d) => JSON.stringify(d))
        .join('\n'),
    );
  await page.getByTestId('story-docs-new').click();
  await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
  await page.getByTestId('doc-page-0').locator('textarea').click();
  await page.keyboard.type('The generator is in the basement.');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('story-doc-dialog')).toBeHidden();
  expect(await docs()).toContain('generator is in the basement');
  // A click outside the window.
  await page.getByTestId('story-docs-new').click();
  await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
  await page.getByTestId('doc-page-0').locator('textarea').click();
  await page.keyboard.type('The key is under the mat.');
  const dlg = (await page.getByTestId('story-doc-dialog').boundingBox())!;
  await page.mouse.click(dlg.x - 10, dlg.y + 50);
  await expect(page.getByTestId('story-doc-dialog')).toBeHidden();
  expect(await docs()).toContain('key is under the mat');
  expect(errors).toEqual([]);
});

test('Ctrl+S right after typing a map name, or a number in Game settings, saves what was typed', async ({ page }) => {
  await start(page);
  const box = page.getByTestId('prop-map-name');
  await box.click();
  await box.fill('Castle Gate');
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('toasts')).toContainText('Saved');
  expect(await page.evaluate(() => ({ name: window.sfm.getLevel()!.name, dirty: window.sfm.isDirty() }))).toEqual({ name: 'Castle Gate', dirty: false });
  // A number box in Game settings.
  await page.evaluate(() => window.sfm.placeThing(22, 22, 'enemy_zombie'));
  await command(page, 'game settings');
  await page.getByTestId('game-settings-tabs').getByRole('radio', { name: 'Enemies' }).click();
  const health = page.locator('[data-testid^="gs-enemy-"][data-testid$="-health"]').first();
  const id = (await health.getAttribute('data-testid'))!.slice('gs-enemy-'.length, -'-health'.length);
  await health.click();
  await health.fill('77');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  expect(await page.evaluate((e) => (window.sfm.gameSettings().enemies as Record<string, { health: number }>)[e]?.health, id)).toBe(77);
  // What was saved comes back after a reload.
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getLevel()!.name)).toBe('Castle Gate');
  expect(await page.evaluate((e) => (window.sfm.gameSettings().enemies as Record<string, { health: number }>)[e]?.health, id)).toBe(77);
});

// ---------------------------------------------------------------- closing the tab warns

async function startSaved(page: Page) {
  await start(page, 'Leave Gauntlet');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
}

async function closeAsks(page: Page): Promise<boolean> {
  let asked = false;
  page.on('dialog', (d) => {
    if (d.type() === 'beforeunload') asked = true;
    void d.accept();
  });
  // Chrome only asks after the page has had a real user gesture (the drawing gave it one).
  await page.close({ runBeforeUnload: true });
  await new Promise((r) => setTimeout(r, 1000));
  return asked;
}

test('closing the tab asks while the pixel art maker has an unsaved drawing', async ({ page }) => {
  await startSaved(page);
  await command(page, 'draw a sprite');
  await drawStrokes(page);
  expect(await page.evaluate(() => window.sfm.isDirty())).toBe(false);
  expect(await closeAsks(page)).toBe(true);
});

test('closing the tab asks while the Animation studio has an unsaved drawing', async ({ page }) => {
  await startSaved(page);
  await command(page, 'animation studio');
  await page.getByTestId('st-begin').click();
  const box = (await page.getByTestId('st-canvas').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20, { steps: 8 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await expect(page.getByTestId('st-undo')).toBeEnabled();
  expect(await closeAsks(page)).toBe(true);
});

/** A 64 × 16 picture of four coloured squares: a sprite sheet of four 16-pixel frames. */
async function openSheet(page: Page) {
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 16;
    const g = c.getContext('2d')!;
    ['#f00', '#0f0', '#00f', '#ff0'].forEach((col, i) => {
      g.fillStyle = col;
      g.fillRect(i * 16 + 2, 2, 12, 12);
    });
    const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'));
    return Array.from(new Uint8Array(await b.arrayBuffer()));
  });
  await openTab(page, 'library');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import-sheet').click();
  await (await chooser).setFiles({ name: 'walker.png', mimeType: 'image/png', buffer: Buffer.from(png) });
  await expect(page.getByTestId('sprite-sheet')).toBeVisible();
}

async function clickFrames(page: Page, n: number) {
  const grid = (await page.getByTestId('sheet-grid').boundingBox())!;
  for (let i = 0; i < n; i++) await page.mouse.click(grid.x + ((i + 0.5) * grid.width) / 4, grid.y + grid.height / 2);
}

test('the sprite sheet maker asks before frames set up are lost: Esc, Cancel and a click outside; Keep, Discard and Save', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  const sheet = page.getByTestId('sprite-sheet');
  const arts = () => page.evaluate(() => window.sfm.art().length);
  const before = await arts();
  // Nothing set up yet: Esc just closes.
  await openSheet(page);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  // Four frames and a name, then each way of closing asks, and Keep keeps it all.
  await openSheet(page);
  await clickFrames(page, 4);
  await page.getByTestId('sheet-name').fill('My walker');
  for (const close of ['Escape', 'outside', 'cancel'] as const) {
    if (close === 'Escape') await page.keyboard.press('Escape');
    else if (close === 'outside') await page.mouse.click(5, 5);
    else await page.getByTestId('sheet-cancel').click();
    await expect(page.getByTestId('sheet-closing'), close).toBeVisible();
    await expect(sheet).toBeVisible();
    await page.getByTestId('sheet-keep').click();
    await expect(page.getByTestId('sheet-closing')).toHaveCount(0);
    await expect(page.getByTestId('sheet-frames').locator('.sheet-frame-chip')).toHaveCount(4);
    await expect(page.getByTestId('sheet-name')).toHaveValue('My walker');
  }
  expect(await arts()).toBe(before);
  // Save from the question: saved, and the window closes.
  await page.keyboard.press('Escape');
  await page.getByTestId('sheet-save-close').click();
  await expect(sheet).toHaveCount(0);
  expect(await arts()).toBe(before + 1);
  expect(await page.evaluate(() => window.sfm.art().some((a) => a.name === 'My walker'))).toBe(true);
  // Discard: nothing saved.
  await openSheet(page);
  await clickFrames(page, 2);
  await page.mouse.click(5, 5);
  await page.getByTestId('sheet-discard').click();
  await expect(sheet).toHaveCount(0);
  expect(await arts()).toBe(before + 1);
  expect(errors).toEqual([]);
});

test('closing the tab asks while the sprite sheet maker has frames set up', async ({ page }) => {
  await startSaved(page);
  await openSheet(page);
  await clickFrames(page, 3);
  expect(await page.evaluate(() => window.sfm.isDirty())).toBe(false);
  expect(await closeAsks(page)).toBe(true);
});

test('Adjust texture asks before changes are lost, and closing the tab warns while it has some', async ({ page }) => {
  const errors = collectErrors(page);
  await startSaved(page);
  await openTab(page, 'floors');
  const open = async () => {
    await page.getByTestId('tex-floor_wood').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Make an adjusted copy…' }).click();
    await expect(page.getByTestId('adjust-texture')).toBeVisible();
  };
  const textures = () => page.evaluate(() => window.sfm.art().filter((a) => a.kind === 'texture').length);
  const before = await textures();
  // No changes: Esc closes at once.
  await open();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('adjust-texture')).toHaveCount(0);
  // A new name: Esc, a click outside and Cancel ask; Keep keeps it; Discard throws it away.
  await open();
  await page.getByTestId('adjust-name').fill('Dark planks');
  for (const close of ['Escape', 'outside', 'cancel'] as const) {
    if (close === 'Escape') await page.keyboard.press('Escape');
    else if (close === 'outside') await page.mouse.click(5, 5);
    else await page.getByTestId('adjust-cancel').click();
    await expect(page.getByTestId('adjust-closing'), close).toBeVisible();
    await page.getByTestId('adjust-keep').click();
    await expect(page.getByTestId('adjust-name')).toHaveValue('Dark planks');
  }
  await page.keyboard.press('Escape');
  await page.getByTestId('adjust-discard').click();
  await expect(page.getByTestId('adjust-texture')).toHaveCount(0);
  expect(await textures()).toBe(before);
  // Save from the question.
  await open();
  await page.getByTestId('adjust-name').fill('Dark planks');
  await page.keyboard.press('Escape');
  await page.getByTestId('adjust-save-close').click();
  await expect(page.getByTestId('adjust-texture')).toHaveCount(0);
  expect(await textures()).toBe(before + 1);
  expect(errors).toEqual([]);
  // Changes not saved: closing the tab asks.
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await open();
  await page.getByTestId('adjust-name').fill('Another');
  expect(await closeAsks(page)).toBe(true);
});

test('closing the tab with everything saved does not ask', async ({ page }) => {
  await startSaved(page);
  await page.getByTestId('map-canvas').click({ position: { x: 5, y: 5 } }); // a user gesture
  expect(await closeAsks(page)).toBe(false);
});

// ---------------------------------------------------------------- undo of a resize

test('select after a map resize, undo the resize, press Delete: nothing unselected is erased', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await command(page, 'change the map size');
  const more = page.getByTestId('resize-dialog').getByRole('button', { name: 'More' }).first();
  for (let i = 0; i < 4; i++) await more.click();
  await page.getByTestId('resize-dialog').getByRole('button', { name: 'Resize' }).click();
  expect(await page.evaluate(() => window.sfm.getLevel()!.width)).toBe(64);
  await page.keyboard.press('v');
  await clickCell(page, 20, 15);
  await expect(page.getByTestId('properties').locator('.prop-summary').first()).toContainText('Cell 20, 15');
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.sfm.getLevel()!.width)).toBe(48);
  await expect(title(page)).toHaveText('Map');
  expect((await cell(page, 20, 20))?.kind).toBe('floor');
  await page.keyboard.press('Delete');
  expect((await cell(page, 20, 20))?.kind).toBe('floor');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- "Pick doors" never swallows clicks

async function startLinking(page: Page): Promise<string> {
  const id = await page.evaluate(() => window.sfm.placeThing(18, 19, 'switch', { angle: 270 }));
  expect(id).toBeTruthy();
  await page.keyboard.press('v');
  await clickCell(page, 18, 19);
  await page.getByTestId('prop-switch-pick').click();
  await expect(page.getByTestId('link-banner')).toBeVisible();
  return id!;
}

test('Pick doors ends when another floor is shown: the Room tool builds there', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await startLinking(page);
  await page.getByTestId('floor-add-top').click();
  await expect(page.getByTestId('link-banner')).toBeHidden();
  await page.keyboard.press('r');
  await dragCells(page, [19, 20], [24, 25]);
  expect((await cell(page, 21, 22))?.kind).toBe('floor');
  // Back on the ground floor the switch is there, but picking stays ended.
  await page.getByTestId('floor-0').click();
  await expect(page.getByTestId('link-banner')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Pick doors ends when its switch is deleted or undone', async ({ page }) => {
  await start(page);
  await startLinking(page);
  await clickCell(page, 18, 19, { button: 'right' });
  await page.getByRole('menuitem', { name: /Delete switch/ }).click();
  await expect(page.getByTestId('link-banner')).toBeHidden();
  await page.keyboard.press('r');
  await dragCells(page, [32, 19], [37, 24]);
  expect((await cell(page, 34, 21))?.kind).toBe('floor');
  // Undo the room and the delete: the switch is back. Pick again, then undo the switch itself.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('v');
  await clickCell(page, 18, 19);
  await page.getByTestId('prop-switch-pick').click();
  await expect(page.getByTestId('link-banner')).toBeVisible();
  await page.keyboard.press('Control+z'); // places the switch: undone
  expect(await page.evaluate(() => window.sfm.things().some((t) => t.type === 'switch'))).toBe(false);
  await expect(page.getByTestId('link-banner')).toBeHidden();
  await page.keyboard.press('r');
  await dragCells(page, [32, 19], [37, 24]);
  expect((await cell(page, 34, 21))?.kind).toBe('floor');
});

// ---------------------------------------------------------------- "Drag an area on the map" and another map

test('going to another map while picking an area: the pick ends and every key still works', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  const first = await page.evaluate(() => window.sfm.getLevel()!.id);
  await page.evaluate((id) => {
    window.sfm.addMap('starter-room', 'Second');
    window.sfm.switchMap(id);
  }, first);
  await openTab(page, 'story');
  await page.getByTestId('story-events-new').click();
  await expect(page.getByTestId('story-event-dialog')).toBeVisible();
  await page.getByTestId('event-pick-area').click();
  await expect(page.getByTestId('pick-banner')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('map-row').nth(1).click();
  await expect(page.getByTestId('pick-banner')).toBeHidden();
  await expect(page.getByTestId('story-event-dialog')).toBeHidden();
  await page.keyboard.press('Control+k');
  await expect(page.getByTestId('command-palette')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await expect(page.locator('[data-tool=select]')).toHaveAttribute('aria-pressed', 'true');
  // Back on the first map the event is still there, and its window opens.
  await page.getByTestId('map-row').nth(0).click();
  expect(await page.evaluate(() => window.sfm.getLevel()!.story.events.length)).toBe(1);
  expect(errors).toEqual([]);
});

test('a story window whose event is on a map left behind closes itself', async ({ page }) => {
  await start(page);
  const first = await page.evaluate(() => window.sfm.getLevel()!.id);
  const second = await page.evaluate((id) => {
    window.sfm.addMap('starter-room', 'Second');
    const s = window.sfm.getLevel()!.id;
    window.sfm.switchMap(id);
    return s;
  }, first);
  await openTab(page, 'story');
  await page.getByTestId('story-events-new').click();
  await expect(page.getByTestId('story-event-dialog')).toBeVisible();
  await page.evaluate((id) => window.sfm.switchMap(id), second);
  await expect(page.getByTestId('story-event-dialog')).toBeHidden();
  await page.keyboard.press('Control+k');
  await expect(page.getByTestId('command-palette')).toBeVisible();
});

// ---------------------------------------------------------------- keys after a switch or slider

const env = (page: Page) => page.evaluate(() => window.sfm.getLevel()!.environment);

test('Ctrl+Z and the tool keys work right after a switch or a slider in Properties', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  expect((await env(page)).rain).toBe(false);
  await page.getByTestId('atmosphere').getByText('Off').click();
  expect((await env(page)).rain).toBe(true);
  await page.keyboard.press('Control+z');
  expect((await env(page)).rain).toBe(false);
  // Tool keys.
  await page.getByTestId('atmosphere').getByText('Off').click();
  await page.keyboard.press('r');
  await expect(page.locator('[data-tool=room]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('v');
  await expect(page.locator('[data-tool=select]')).toHaveAttribute('aria-pressed', 'true');
  // A slider.
  const before = (await env(page)).fogDensity;
  const fog = page.getByTestId('prop-fog');
  const b = (await fog.boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.9, b.y + b.height / 2);
  expect((await env(page)).fogDensity).not.toBe(before);
  await page.keyboard.press('Control+z');
  expect((await env(page)).fogDensity).toBe(before);
  expect(errors).toEqual([]);
});

test('the + key (Shift and =) zooms in and _ zooms out, as the key list says', async ({ page }) => {
  await start(page);
  await page.getByTestId('map-canvas').focus();
  const z0 = (await page.evaluate(() => window.sfm.getView())).zoom;
  await page.keyboard.press('Shift+Equal');
  const z1 = (await page.evaluate(() => window.sfm.getView())).zoom;
  expect(z1).toBeGreaterThan(z0);
  await page.keyboard.press('Shift+Minus');
  expect((await page.evaluate(() => window.sfm.getView())).zoom).toBeLessThan(z1);
});

// ---------------------------------------------------------------- Properties: mixed values, Esc in name boxes

test('+ and − beside a mixed floor height raise and lower each cell, not flatten them', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await page.keyboard.press('v');
  await dragCells(page, [20, 20], [21, 20]);
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageUp');
  await dragCells(page, [20, 20], [21, 21]);
  const h = page.getByTestId('prop-floor-height');
  await expect(h.locator('input')).toHaveAttribute('placeholder', 'mixed');
  await h.getByRole('button', { name: 'More' }).click();
  expect([(await cell(page, 20, 20))!.floorHeight, (await cell(page, 20, 21))!.floorHeight]).toEqual([5, 1]);
  await h.getByRole('button', { name: 'Less' }).click();
  expect([(await cell(page, 20, 20))!.floorHeight, (await cell(page, 20, 21))!.floorHeight]).toEqual([4, 0]);
  expect(errors).toEqual([]);
});

test('Esc in the map or floor name box puts the old name back', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  for (const [id, read] of [
    ['prop-map-name', () => page.evaluate(() => window.sfm.getLevel()!.name)],
    ['prop-floor-name', () => page.evaluate(() => window.sfm.getLevel()!.floors[0].name)],
  ] as const) {
    const before = await read();
    const box = page.getByTestId(id);
    await box.click();
    await box.fill('Typed by mistake');
    await page.keyboard.press('Escape');
    await expect(box).toHaveValue(before);
    expect(await read()).toBe(before);
  }
  expect(errors).toEqual([]);
});

test('the floor menu "Rename or change height…" shows the floor settings even with cells selected', async ({ page }) => {
  await start(page);
  await page.keyboard.press('v');
  await dragCells(page, [20, 20], [21, 21]);
  await expect(title(page)).toHaveText('4 Cells');
  await page.getByTestId('floor-menu').click();
  await page.getByRole('menuitem', { name: /Rename or change height/ }).click();
  await expect(page.getByTestId('prop-floor-name')).toBeVisible();
});

// ---------------------------------------------------------------- Esc on menus keeps the selection

test('Esc on the right-click menu or a texture pop-up closes it and keeps the selection', async ({ page }) => {
  await start(page);
  await page.keyboard.press('v');
  await dragCells(page, [19, 20], [22, 23]);
  await expect(title(page)).toHaveText('16 Cells');
  await clickCell(page, 20, 21, { button: 'right' });
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(title(page)).toHaveText('16 Cells');
  await page.getByTestId('prop-floor-tex').click();
  await expect(page.locator('[data-testid^="tex-option-"]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid^="tex-option-"]')).toHaveCount(0);
  await expect(title(page)).toHaveText('16 Cells');
});

// ---------------------------------------------------------------- objects stay out of walls

test('a pasted enemy is left out of walls and empty space; a dragged one stops at the wall', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await page.evaluate(() => window.sfm.placeThing(22, 22, 'enemy_zombie'));
  await page.keyboard.press('v');
  await clickCell(page, 22, 22);
  await page.keyboard.press('Control+c');
  const undoBefore = await page.evaluate(() => window.sfm.history().undo.length);
  await page.keyboard.press('Control+v');
  await clickCell(page, 24, 18); // the room's top wall
  await page.keyboard.press('Control+v');
  await clickCell(page, 40, 22); // empty space outside the room
  const where = async () =>
    (await page.evaluate(() => window.sfm.things().filter((t) => t.type === 'enemy_zombie'))).map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`);
  expect(await where()).toEqual(['22,22']);
  expect(await page.evaluate(() => window.sfm.history().undo.length)).toBe(undoBefore); // no empty undo steps
  // Pasted onto open floor, it goes in.
  await page.keyboard.press('Control+v');
  await clickCell(page, 25, 23);
  expect((await where()).sort()).toEqual(['22,22', '25,23']);
  // Dragged into the top wall with the Select tool: it stops on the floor.
  await page.keyboard.press('Escape');
  const a = await cellPoint(page, 22, 22);
  const b = await cellPoint(page, 22, 18);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  for (const w of await where()) {
    const [x, y] = w.split(',').map(Number);
    expect((await cell(page, x, y))?.kind).toBe('floor');
  }
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- a tune stops with the project

test('a tune started with Listen stops when the project is closed', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { tuneStarts: number; tuneStops: number };
    w.tuneStarts = 0;
    w.tuneStops = 0;
    const start = AudioBufferSourceNode.prototype.start;
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof start>) {
      w.tuneStarts++;
      return start.apply(this, a);
    };
    AudioBufferSourceNode.prototype.stop = function (...a: Parameters<typeof stop>) {
      w.tuneStops++;
      return stop.apply(this, a);
    };
  });
  await start(page, 'Tune Gauntlet');
  // The map's own tune, listened to from Properties (the Music window stops its tunes when it closes).
  await page.evaluate(() => window.sfm.setMapMusic(window.sfm.makeMusic({ mood: 'tense', genre: 'horror', seed: 7 })));
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await page.getByTestId('prop-music-play').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { tuneStarts: number }).tuneStarts), { timeout: 20_000 }).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as unknown as { tuneStops: number }).tuneStops)).toBe(0);
  await page.keyboard.press('Control+o');
  await expect(page.getByTestId('home')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { tuneStops: number }).tuneStops)).toBeGreaterThan(0);
});

// ---------------------------------------------------------------- the layout between phone and desktop

test('the map keeps room at in-between window sizes, and the top bar and zoom bar fit', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await start(page, 'A Rather Long Project Name For The Top Bar');
  for (const [w, h] of [
    [821, 501],
    [900, 600],
    [1024, 700],
    [1100, 760],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
      const canvas = box('[data-testid=map-canvas]');
      const area = box('.map-area');
      const strip = document.querySelector('[data-testid=floor-bar]')?.getBoundingClientRect();
      const vc = box('[data-testid=view-controls]');
      const find = box('[data-testid=open-commands]');
      const settings = box('[data-testid=open-settings]');
      return {
        canvasW: canvas.width,
        vcInside: vc.left >= (strip && strip.width ? strip.right : area.left) - 1 && vc.right <= area.right + 1,
        buttonsFit: [find, settings].every((b) => b.right <= innerWidth + 1 && b.width >= 30),
        scroll: document.documentElement.scrollWidth <= innerWidth + 1,
      };
    });
    expect(r.canvasW, `${w}x${h}: the map is ${r.canvasW}px wide`).toBeGreaterThanOrEqual(340);
    expect(r.vcInside, `${w}x${h}: the zoom bar stays inside the map`).toBe(true);
    expect(r.buttonsFit, `${w}x${h}: Find and Settings fit on the top bar`).toBe(true);
    expect(r.scroll, `${w}x${h}: the page does not scroll sideways`).toBe(true);
  }
  // A normal desktop window keeps the full layout with the panels.
  await expect(page.getByTestId('editor')).not.toHaveClass(/compact/);
  await expect(page.getByTestId('properties')).toBeVisible();
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- the Animation studio asks, and keeps asking

/** The Animation studio with one stroke drawn (not saved to the project). */
async function drawInStudio(page: Page) {
  await command(page, 'animation studio');
  await page.getByTestId('st-begin').click();
  const box = (await page.getByTestId('st-canvas').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('st-undo')).toBeEnabled();
}

test('Animation studio: a second Esc or click outside keeps asking; only "Close without saving" throws the drawing away', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await drawInStudio(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('st-closing')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('studio')).toBeVisible();
  await expect(page.getByTestId('st-closing')).toBeVisible();
  await page.getByTestId('st-keep').click();
  await expect(page.getByTestId('st-closing')).toBeHidden();
  // A click outside asks; a second one keeps asking.
  await page.mouse.click(5, 5);
  await expect(page.getByTestId('st-closing')).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(page.getByTestId('studio')).toBeVisible();
  await expect(page.getByTestId('st-closing')).toBeVisible();
  await expect(page.getByTestId('st-undo')).toBeEnabled(); // the stroke is still there
  await page.getByTestId('st-discard').click();
  await expect(page.getByTestId('studio')).toBeHidden();
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- a question never replaces a drawing

/** Another tab opens the project and saves it, so saving here asks which version to keep. */
async function savedInAnotherTab(page: Page) {
  const other = await page.context().newPage();
  await other.goto('/'); // reopens the last project: the same one
  await expect(other.getByTestId('editor')).toBeVisible();
  expect(
    await other.evaluate(async () => {
      window.sfm.createRoom(30, 30, 5, 5);
      return window.sfm.save();
    }),
  ).toBe(true);
  await other.close();
}

test('Ctrl+S with a drawing open: "Saved somewhere else" shows over the pixel art maker, and the drawing comes back', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'Two Tabs Drawing');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await savedInAnotherTab(page);
  await page.evaluate(() => window.sfm.createRoom(2, 2, 5, 5)); // a change here, not saved
  const before = await artCount(page);
  await command(page, 'draw a sprite');
  await drawStrokes(page);
  await page.keyboard.press('Control+s');
  const question = page.getByTestId('confirm-dialog');
  await expect(question).toContainText('saved in another tab or window');
  await expect(page.getByTestId('pixel-art')).toHaveCount(1); // waiting under the question
  // Esc is for the question: it closes, and the drawing is back as it was (Esc did not reach it).
  await page.keyboard.press('Escape');
  await expect(question).toBeHidden();
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  await expect(page.getByTestId('pa-closing')).toBeHidden();
  // Again, and "Keep mine": the project is saved, and the drawing is still there to save.
  await page.keyboard.press('Control+s');
  await question.getByTestId('confirm-more').click();
  await expect(question).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pa-closing')).toBeVisible(); // still unsaved: it asks
  await page.getByTestId('pa-save-close').click();
  await expect(page.getByTestId('pixel-art')).toBeHidden();
  expect(await artCount(page)).toBe(before + 1);
  expect(errors).toEqual([]);
});

test('Ctrl+S with the Animation studio open: the drawing stays through "Open the other copy" and "Save mine as a copy"', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'Two Tabs Studio');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await savedInAnotherTab(page);
  await page.evaluate(() => window.sfm.createRoom(2, 2, 5, 5));
  await drawInStudio(page);
  await page.keyboard.press('Control+s');
  const question = page.getByTestId('confirm-dialog');
  await expect(question).toContainText('saved in another tab or window');
  await expect(page.getByTestId('studio')).toHaveCount(1);
  // Open what the other tab saved: this tab's map changes go, the drawing stays.
  await question.getByTestId('confirm-alt').click();
  await expect(question).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.sfm.getCell(30, 30)?.kind)).toBe('wall');
  await expect(page.getByTestId('studio')).toBeVisible();
  await expect(page.getByTestId('st-undo')).toBeEnabled();
  // Another save there, a change here, Ctrl+S, "Save mine as a copy": the drawing goes on with the copy.
  await savedInAnotherTab(page);
  await page.evaluate(() => window.sfm.createRoom(2, 12, 5, 5));
  await page.keyboard.press('Control+s');
  await question.getByTestId('confirm-ok').click();
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.name)).toBe('Two Tabs Studio (copy)');
  await expect(page.getByTestId('studio')).toBeVisible();
  await expect(page.getByTestId('st-undo')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('st-closing')).toBeVisible(); // still unsaved: it asks
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- Ctrl+S keeps the cursor in the box

test('typing goes on after Ctrl+S: the cursor stays where it was, and Backspace stays in the box', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  const box = page.getByTestId('prop-map-name');
  await box.click();
  await box.fill('Castle');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  expect(await page.evaluate(() => window.sfm.getLevel()!.name)).toBe('Castle');
  await page.keyboard.type(' Gate'); // "e" is the Eraser key: it must type, not pick a tool
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('Castle Gate');
  await expect(page.locator('[data-tool=erase]')).not.toHaveAttribute('aria-pressed', 'true');
  // The cursor goes back where it was, not to the end.
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+s');
  await page.keyboard.type('Old ');
  await expect(box).toHaveValue('Old Castle Gate');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.sfm.getLevel()!.name)).toBe('Old Castle Gate');
  // Backspace after Ctrl+S in a boss name deletes a letter, not the selected enemy.
  const zombie = await page.evaluate(() => {
    const id = window.sfm.placeThing(22, 22, 'enemy_zombie')!;
    window.sfm.setThingProps(id, { boss: true });
    return id;
  });
  await page.keyboard.press('v');
  await clickCell(page, 22, 22);
  const boss = page.getByTestId('prop-enemy-name');
  await boss.click();
  await boss.fill('Gatekeeper');
  await page.keyboard.press('Control+s');
  await page.keyboard.press('Backspace');
  await expect(boss).toBeFocused();
  await expect(boss).toHaveValue('Gatekeepe');
  expect(await page.evaluate((id) => window.sfm.things().some((t) => t.id === id), zombie)).toBe(true);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- tool keys after a drop-down

test('after choosing from a drop-down, the tool keys pick tools; the arrow keys still change it', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  const weather = page.getByTestId('prop-weather');
  await weather.selectOption('storm');
  await weather.focus();
  await page.keyboard.press('b');
  await expect(page.locator('[data-tool=wall]')).toHaveAttribute('aria-pressed', 'true');
  expect((await env(page)).weather).toBe('storm'); // not "Blizzard"
  await page.keyboard.press('v');
  await expect(page.locator('[data-tool=select]')).toHaveAttribute('aria-pressed', 'true');
  expect((await env(page)).weather).toBe('storm');
  await page.keyboard.press('ArrowDown');
  expect((await env(page)).weather).toBe('snow');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- Esc in every name and text box

test('Esc in any name, text or number box in Properties puts back what was there and keeps nothing', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await page.evaluate(() => {
    const s = window.sfm;
    s.setThingProps(s.placeThing(20, 20, 'enemy_zombie')!, { boss: true, name: 'Gatekeeper' });
    for (const [x, y, type] of [
      [22, 20, 'npc'],
      [24, 20, 'artifact'],
      [20, 22, 'sign_post'],
      [22, 22, 'teleport_dest'],
    ] as const)
      s.placeThing(x, y, type);
  });
  const at: Record<string, [number, number]> = { zombie: [20, 20], npc: [22, 20], artifact: [24, 20], sign: [20, 22], dest: [22, 22] };
  const project = () => page.evaluate(() => JSON.stringify(window.sfm.getProject()));
  await page.keyboard.press('v');
  for (const [thing, box, typed] of [
    ['zombie', 'prop-enemy-name', 'Typed by mistake'],
    ['zombie', 'prop-enemy-health', '999'],
    ['npc', 'prop-npc-name', 'Typed by mistake'],
    ['artifact', 'prop-artifact-name', 'Typed by mistake'],
    ['sign', 'prop-sign-text', 'Typed by mistake'],
    ['dest', 'prop-dest-name', 'Typed by mistake'],
  ] as const) {
    await clickCell(page, ...at[thing]);
    const input = page.getByTestId(box);
    await expect(input, box).toBeVisible();
    const old = await input.inputValue();
    const before = await project();
    await input.click();
    await input.fill(typed);
    await page.keyboard.press('Escape');
    await expect(input, box).toHaveValue(old);
    await expect(input, box).not.toBeFocused();
    expect(await project(), box).toBe(before);
  }
  // A number box with − and +: the floor height of selected cells.
  await dragCells(page, [21, 23], [22, 23]);
  const height = page.getByTestId('prop-floor-height').locator('input');
  const old = await height.inputValue();
  const before = await project();
  await height.click();
  await height.fill('7');
  await page.keyboard.press('Escape');
  await expect(height).toHaveValue(old);
  expect(await project()).toBe(before);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- objects stay out of doorways

test('a pasted or dragged enemy stays out of a doorway, as Place Object does', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  expect(await page.evaluate(() => window.sfm.placeDoor(24, 18))).toBe(true); // a doorway in the room's top wall
  expect((await cell(page, 24, 18))?.door).toBeTruthy();
  await page.evaluate(() => window.sfm.placeThing(24, 21, 'enemy_zombie'));
  const where = async () =>
    (await page.evaluate(() => window.sfm.things().filter((t) => t.type === 'enemy_zombie'))).map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`);
  await page.keyboard.press('v');
  await clickCell(page, 24, 21);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await clickCell(page, 24, 18); // the doorway
  expect(await where()).toEqual(['24,21']);
  await expect(page.getByTestId('toasts')).toContainText('not in doorways');
  // Dragged into the doorway with the Select tool: it stops in front of it.
  await page.keyboard.press('Escape');
  await clickCell(page, 24, 21);
  const a = await cellPoint(page, 24, 21);
  const b = await cellPoint(page, 24, 18);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  const [x, y] = (await where())[0].split(',').map(Number);
  expect((await cell(page, x, y))?.door ?? null).toBeNull();
  expect([x, y]).toEqual([24, 19]);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- a new note starts empty

test('a new note page starts empty, with "Write the text here." only as a hint', async ({ page }) => {
  await start(page);
  await openTab(page, 'story');
  await page.getByTestId('story-docs-new').click();
  const text = page.getByTestId('doc-page-text-0');
  await expect(text).toHaveValue('');
  await expect(text).toHaveAttribute('placeholder', 'Write the text here.');
  await text.click();
  await page.keyboard.type('The key is in the boiler room.');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.sfm.getProject()!.story.documents.at(-1)!.pages[0].text)).toBe('The key is in the boiler room.');
});

// ---------------------------------------------------------------- more layout

test('small windows: every tool option can be reached, and the "?" and Properties button sit clear of them', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await page.keyboard.press('r');
  for (const [w, h] of [
    [821, 501],
    [900, 600],
    [1024, 700],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid=tool-options]')!;
      const b = bar.getBoundingClientRect();
      const opts = [...bar.querySelectorAll('.opt, .stepper, select, button')].map((e) => e.getBoundingClientRect()).filter((x) => x.width);
      const q = bar.querySelector('.tool-hint-icon')!.getBoundingClientRect();
      const pill = document.querySelector('.props.collapsed')?.getBoundingClientRect();
      const hit = (x: DOMRect, y: DOMRect) => x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
      return {
        inside: opts.every((x) => x.left >= b.left - 1 && x.right <= b.right + 1),
        qClear: opts.every((x) => !hit(x, q)),
        pillClear: !pill || pill.top >= b.bottom,
      };
    });
    expect(r.inside, `${w}x${h}: every option is inside the bar`).toBe(true);
    expect(r.qClear, `${w}x${h}: the "?" is clear of the options`).toBe(true);
    expect(r.pillClear, `${w}x${h}: the Properties button is below the bar`).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('the full layout: three texture cards fit the panel, and the zoom bar keeps to one line', async ({ page }) => {
  await start(page);
  await openTab(page, 'walls');
  for (const [w, h] of [
    [1100, 760],
    [1200, 800],
    [1280, 800],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const panel = document.querySelector('.side-panel')!.getBoundingClientRect();
      const cards = [...document.querySelectorAll('.side-panel .tex-card')].slice(0, 3).map((c) => c.getBoundingClientRect());
      const vc = document.querySelector('[data-testid=view-controls]')!;
      const tops = new Set([...vc.children].map((c) => Math.round(c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2)));
      return { cardsFit: cards.length === 3 && cards.every((c) => c.right <= panel.right && c.left >= panel.left), rows: tops.size };
    });
    expect(r.cardsFit, `${w}x${h}: three texture cards fit`).toBe(true);
    expect(r.rows, `${w}x${h}: zoom bar rows`).toBe(1);
  }
});

test('in a small window the "Created project" message is all on screen', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await start(page);
  const t = page.getByTestId('toasts').locator('.toast').first();
  await expect(t).toContainText('Created project');
  const b = (await t.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(900);
});

// ---------------------------------------------------------------- the studio's Open… asks first

test('Animation studio: Open… in place of an unsaved drawing asks; Keep drawing keeps it and its undo', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await drawInStudio(page);
  // A studio file to open: this drawing, downloaded.
  const download = page.waitForEvent('download');
  await page.getByTestId('st-dl-studio').click();
  const buffer = readFileSync(await (await download).path());
  const openFile = async () => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('st-open-file').click();
    await (await chooser).setFiles({ name: 'Other drawing.sfmsprite', mimeType: 'application/json', buffer });
  };
  await openFile();
  const question = page.getByTestId('st-closing');
  await expect(question).toContainText('in place of this drawing');
  await expect(page.getByTestId('st-discard')).toHaveText('Open without saving');
  // Esc and a click outside leave the question showing.
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(question).toBeVisible();
  await page.getByTestId('st-keep').click();
  await expect(question).toBeHidden();
  await expect(page.getByTestId('st-undo')).toBeEnabled(); // the drawing and its undo are still there
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('st-discard')).toHaveText('Close without saving'); // still unsaved: it asks
  await page.getByTestId('st-keep').click();
  // "Open without saving" opens the file in its place.
  await openFile();
  await page.getByTestId('st-discard').click();
  await expect(question).toBeHidden();
  await expect(page.getByTestId('st-undo')).toBeDisabled();
  await expect(page.getByTestId('studio')).toBeVisible();
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- Ctrl+S keeps a space just typed

test('a space typed just before Ctrl+S stays: every name box goes on with exactly what was typed', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await page.evaluate(() => {
    const s = window.sfm;
    s.setThingProps(s.placeThing(20, 20, 'enemy_zombie')!, { boss: true });
    s.placeThing(22, 20, 'npc');
    s.placeThing(24, 20, 'artifact');
    s.placeThing(22, 22, 'teleport_dest');
  });
  const prop = (x: number, y: number) =>
    page.evaluate(([px, py]) => window.sfm.getLevel()!.floors[0].things.find((t) => Math.floor(t.x) === px && Math.floor(t.y) === py)!.props.name, [
      x,
      y,
    ] as const);
  const boxes: [string, [number, number] | null, () => Promise<unknown>][] = [
    ['prop-map-name', null, () => page.evaluate(() => window.sfm.getLevel()!.name)],
    ['prop-floor-name', null, () => page.evaluate(() => window.sfm.getLevel()!.floors[0].name)],
    ['prop-game-title', null, () => page.evaluate(() => window.sfm.getProject()!.settings.title)],
    ['prop-enemy-name', [20, 20], () => prop(20, 20)],
    ['prop-npc-name', [22, 20], () => prop(22, 20)],
    ['prop-artifact-name', [24, 20], () => prop(24, 20)],
    ['prop-dest-name', [22, 22], () => prop(22, 22)],
  ];
  await page.keyboard.press('v');
  for (const [id, at, read] of boxes) {
    if (at) await clickCell(page, ...at);
    else await page.keyboard.press('Escape'); // nothing selected: the map's own boxes
    const box = page.getByTestId(id);
    await box.click();
    await box.fill('Old ');
    await page.keyboard.press('Control+s');
    await expect.poll(() => page.evaluate(() => window.sfm.isDirty()), { message: id }).toBe(false);
    await page.keyboard.type('Gate');
    await expect(box, id).toHaveValue('Old Gate');
    await expect(box, id).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await read(), id).toBe('Old Gate');
  }
  // The space is tidied away when the box is left.
  await page.keyboard.press('Escape');
  const mapName = page.getByTestId('prop-map-name');
  await mapName.fill('Tidy ');
  await page.keyboard.press('Control+s');
  await expect(mapName).toHaveValue('Tidy ');
  await page.keyboard.press('Tab');
  await expect(mapName).toHaveValue('Tidy');
  expect(await page.evaluate(() => window.sfm.getLevel()!.name)).toBe('Tidy');
  // A name box in a story window.
  await openTab(page, 'story');
  await page.getByTestId('story-docs-new').click();
  const name = page.getByTestId('doc-name');
  await name.click();
  await name.fill('Diary ');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await page.keyboard.type('Two');
  await expect(name).toHaveValue('Diary Two');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.sfm.getProject()!.story.documents.at(-1)!.name)).toBe('Diary Two');
  expect(errors).toEqual([]);
});

test('letters on a drop-down that are not tool keys do not change it', async ({ page }) => {
  await start(page);
  const weather = page.getByTestId('prop-weather');
  await weather.selectOption('storm');
  await weather.focus();
  for (const k of ['n', 's', 'h', 'x']) await page.keyboard.press(k);
  expect((await env(page)).weather).toBe('storm');
});

test('the project name shows whole on the top bar when there is room, and never over the buttons', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await start(page, 'Layout Check With A Long Project Name');
  const name = page.locator('.tb-project-name');
  const check = () =>
    name.evaluate((b) => ({
      cut: b.scrollWidth > b.clientWidth + 1,
      clear: b.getBoundingClientRect().left >= document.querySelector('[data-testid=export-button]')!.getBoundingClientRect().right,
    }));
  expect(await check()).toEqual({ cut: false, clear: true });
  await name.click();
  await page.locator('.modal input').fill('A Rather Long Project Name For The Top Bar');
  await page.keyboard.press('Enter');
  await expect(name).toHaveText('A Rather Long Project Name For The Top Bar');
  expect((await check()).clear).toBe(true); // at 1100 it is shortened (…), not drawn over Export
  await page.setViewportSize({ width: 1280, height: 800 });
  expect(await check()).toEqual({ cut: false, clear: true });
});

// ---------------------------------------------------------------- floors, ceilings and whole rooms

/** An empty project with two rooms apart: floor 7–12 × 7–12 and 19–24 × 7–12, walls round each. */
async function twoRooms(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Room Looks', 'empty');
    window.sfm.createRoom(6, 6, 8, 8);
    window.sfm.createRoom(18, 6, 8, 8);
    window.sfm.placePlayerStart(11, 11, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Floor, ceiling and wall textures of a room of twoRooms: a floor cell in it, and its top-left wall corner. */
const looks = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([px, py]) => {
      const c = window.sfm.getCell(px, py)!;
      return { floor: c.floor, ceiling: c.ceiling, wall: window.sfm.getCell(px < 16 ? 6 : 18, 6)!.wall };
    },
    [x, y] as const,
  );

/** Double-click a cell with the Select tool; with Shift, the room is added to the selection. */
async function pickRoom(page: Page, x: number, y: number, add = false) {
  const p = await cellPoint(page, x, y);
  if (add) await page.keyboard.down('Shift');
  await page.mouse.dblclick(p.x, p.y);
  if (add) await page.keyboard.up('Shift');
}

const floorsSelected = async (page: Page) => Number(/(\d+) floor/.exec((await page.locator('.prop-summary').textContent()) ?? '')?.[1] ?? 0);

test('"this room" is the whole room up to its walls and doors: a rug, a pool, steps and a style\'s centre are in it', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const ids = await page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Whole Rooms', 'empty');
    s.createRoom(4, 4, 14, 12); // inside x 5..16, y 5..14
    s.placePlayerStart(6, 6, 0);
    const rug: { x: number; y: number }[] = [];
    for (let x = 8; x <= 11; x++) for (let y = 8; y <= 10; y++) rug.push({ x, y });
    const carpet = s.textures({ category: 'floor', search: 'carpet' })[0].id;
    s.paint(rug, 'floor', carpet);
    s.setWater({ x: 13, y: 11, w: 2, h: 2 }, { depth: 'shallow' });
    // A raised step, and a door to a second room that is not part of this one.
    s.select([{ x: 6, y: 13 }]);
    s.setHeights({ floorHeight: 1 });
    s.select([]);
    s.createRoom(18, 4, 8, 12);
    s.placeDoor(17, 8);
    return { carpet };
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.keyboard.press('v');
  const selected = () => floorsSelected(page);
  const inside = 12 * 10;
  // Double-click on the rug, on the plain floor, in the pool: the same whole room each time.
  for (const [x, y] of [
    [9, 9],
    [5, 5],
    [13, 11],
    [6, 13],
  ] as const) {
    await page.keyboard.press('Escape');
    await pickRoom(page, x, y);
    await expect.poll(selected, `double-click (${x}, ${y})`).toBe(inside);
  }
  // The right-click menu's "Select this room" agrees, and the paint bucket still fills only the same floor.
  await page.keyboard.press('Escape');
  const p = await cellPoint(page, 9, 9);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /^Select this room/ }).click();
  await expect.poll(selected).toBe(inside);
  expect(await page.evaluate(() => window.sfm.selectRoom(5, 5))).toBe(inside);
  // A room style with a centre: Reset this room, from the rug, puts default textures on all of it.
  await page.keyboard.press('Escape');
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /^Reset this room/ }).click();
  const floors = await page.evaluate(() => {
    const out = new Set<string>();
    for (let y = 5; y <= 14; y++) for (let x = 5; x <= 16; x++) out.add(window.sfm.getCell(x, y)!.floor);
    return [...out];
  });
  expect(floors).toHaveLength(1);
  expect(floors[0]).not.toBe(ids.carpet);
  // The room next door, through the door, is not touched.
  expect(await page.evaluate(() => window.sfm.getCell(20, 8)!.floor)).not.toBe(ids.carpet);
  expect(errors).toEqual([]);
});

test("Restyle this room… from the middle of a room style's centre restyles the whole room, as sfm.applyRoomStyle does", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const style = await page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Style Centres', 'empty');
    s.addRoomPreset(2, 2, 14, 14, 'terraform');
    s.addRoomPreset(20, 2, 14, 14, 'terraform');
    s.placePlayerStart(3, 3, 0);
    return s.roomPresets().find((r) => r.id === 'lab')!;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // The centre of the first room: a cell with another floor than its edge.
  const centre = await page.evaluate(() => {
    for (let y = 3; y < 15; y++) for (let x = 3; x < 15; x++) if (window.sfm.getCell(x, y)!.floor !== window.sfm.getCell(3, 8)!.floor) return { x, y };
    return null;
  });
  expect(centre).not.toBeNull();
  await page.keyboard.press('v');
  await page.keyboard.press('Escape');
  const p = await cellPoint(page, centre!.x, centre!.y);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /^Restyle this room/ }).click();
  await page.getByTestId('restyle-style').selectOption('lab');
  await page.getByTestId('restyle-go').click();
  // By hand in the first room; by window.sfm in the second: the same cells change.
  await page.evaluate(() => window.sfm.applyRoomStyle({ x: 21, y: 8 }, 'lab'));
  const diff = await page.evaluate(() => {
    const bad: string[] = [];
    for (let y = 2; y <= 16; y++)
      for (let x = 2; x <= 16; x++) {
        const a = window.sfm.getCell(x, y)!;
        const b = window.sfm.getCell(x + 18, y)!;
        if (a.floor !== b.floor || a.ceiling !== b.ceiling || a.wall !== b.wall) bad.push(`(${x}, ${y})`);
      }
    return bad;
  });
  expect(diff).toEqual([]);
  expect(await page.evaluate(() => window.sfm.getCell(3, 8)!.floor)).toBe(style.floor);
  expect(errors).toEqual([]);
});

/** Each filter button, textures it must show and textures it must not (another material or condition), checked by eye on the pictures. */
const FLOOR_FILTERS: [string, string[], string[]][] = [
  ['tex-condition-clean', ['floor_concrete_polished', 'floor_lab', 'floor_epoxy_white'], ['floor_tile_dirty', 'floor_carpet_moldy', 'floor_concrete_rebar']],
  ['tex-condition-worn', ['floor_wood_painted', 'floor_linoleum', 'floor_carpet_damaged'], ['floor_concrete_polished', 'floor_badlands', 'floor_nest']],
  ['tex-condition-damaged', ['floor_concrete_rebar', 'floor_tile_cracked', 'floor_carpet_burned'], ['floor_perforated', 'floor_concrete', 'floor_rock']],
  ['tex-condition-dirty', ['floor_tile_dirty', 'floor_metal_rusted', 'floor_carpet_moldy'], ['floor_ash', 'floor_wasteland', 'floor_lab']],
  ['tex-condition-bloody', ['floor_tile_blood', 'floor_carpet_bloody'], ['floor_tile', 'floor_lava']],
  ['tex-condition-overgrown', ['floor_overgrown', 'floor_asphalt_cracked'], ['floor_moss', 'floor_swamp', 'floor_tundra']],
  ['tex-structure-tiles', ['floor_tile', 'floor_tile_black', 'floor_mosaic', 'floor_vct'], ['floor_concrete', 'floor_wood', 'floor_carpet']],
  ['tex-structure-wood', ['floor_wood', 'floor_parquet', 'floor_ship_deck', 'floor_barn'], ['floor_carpet_burned', 'floor_rushes', 'floor_cobble']],
  [
    'tex-structure-stone',
    ['floor_stone', 'floor_marble', 'floor_cobble', 'floor_cathedral', 'floor_dungeon'],
    ['floor_concrete_cracked', 'floor_gravel', 'floor_riverbed'],
  ],
  ['tex-structure-concrete', ['floor_concrete', 'floor_concrete_polished', 'floor_asphalt'], ['floor_tar', 'floor_sandstone', 'floor_brick_paving']],
  ['tex-structure-metal', ['floor_metal', 'floor_grate', 'floor_catwalk', 'floor_tread_alu'], ['floor_cathedral', 'floor_concrete']],
  [
    'tex-structure-soft',
    ['floor_carpet', 'floor_rubber', 'floor_tatami', 'floor_office_carpet'],
    ['floor_dungeon', 'floor_grass_dead', 'floor_nest', 'floor_barn'],
  ],
  [
    'tex-structure-ground',
    ['floor_dirt', 'floor_grass', 'floor_sand', 'floor_snow', 'floor_rock'],
    ['floor_concrete_polished', 'floor_damaged', 'floor_cryo', 'floor_overgrown'],
  ],
  [
    'tex-structure-liquid',
    ['floor_lava', 'floor_acid', 'floor_slime', 'floor_tar'],
    ['floor_swamp', 'floor_basalt', 'floor_hive', 'floor_concrete_damp', 'floor_wood_rotten', 'floor_carpet_moldy'],
  ],
  ['tex-structure-organic', ['floor_flesh', 'floor_hive'], ['floor_epoxy', 'floor_epoxy_white']],
];
const CEILING_FILTERS: [string, string[], string[]][] = [
  ['tex-condition-clean', ['ceil_lab', 'ceil_plaster'], ['ceil_mold', 'ceil_soot']],
  ['tex-condition-worn', ['ceil_wood_rotten'], ['ceil_lab']],
  ['tex-condition-damaged', ['ceil_collapsed', 'ceil_bullet', 'ceil_concrete_cracked'], ['ceil_concrete', 'ceil_lab']],
  ['tex-condition-dirty', ['ceil_mold', 'ceil_rust'], ['ceil_lab', 'ceil_plaster']],
  ['tex-condition-bloody', ['ceil_blood'], ['ceil_panels']],
  ['tex-condition-overgrown', ['ceil_roots'], ['ceil_cave', 'ceil_canopy']],
  ['tex-structure-panels', ['ceil_panels', 'ceil_tiles', 'ceil_tiles_black'], ['ceil_concrete', 'ceil_beams']],
  ['tex-structure-beams', ['ceil_beams', 'ceil_wood', 'ceil_logs'], ['ceil_plaster', 'ceil_metal']],
  ['tex-structure-plaster', ['ceil_plaster', 'ceil_popcorn', 'ceil_fresco', 'ceil_coffered'], ['ceil_concrete', 'ceil_wood', 'ceil_vault']],
  ['tex-structure-stone', ['ceil_vault', 'ceil_dwarven', 'ceil_cathedral'], ['ceil_cave', 'ceil_concrete']],
  ['tex-structure-concrete', ['ceil_concrete', 'ceil_waffle', 'ceil_garage'], ['ceil_pipes', 'ceil_vault']],
  ['tex-structure-metal', ['ceil_metal', 'ceil_pipes', 'ceil_duct', 'ceil_vent'], ['ceil_plaster', 'ceil_wood']],
  ['tex-structure-rock', ['ceil_cave', 'ceil_crystal', 'ceil_roots'], ['ceil_vault', 'ceil_concrete']],
  ['tex-structure-open', ['ceil_skylight', 'ceil_canopy', 'ceil_tent'], ['ceil_temple', 'ceil_cathedral']],
  ['tex-structure-organic', ['ceil_alien', 'ceil_infested'], ['ceil_station', 'ceil_webs']],
];

test('Floors and Ceilings: each condition and kind button shows its own textures and none of another material', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  for (const [tab, checks] of [
    ['floors', FLOOR_FILTERS],
    ['ceilings', CEILING_FILTERS],
  ] as const) {
    await openTab(page, tab);
    for (const [button, want, not] of checks) {
      await page.getByTestId(button).click();
      await expect(page.getByTestId(button)).toHaveAttribute('aria-pressed', 'true');
      for (const id of want) await expect.soft(page.getByTestId(`tex-${id}`), `${tab} ${button} shows ${id}`).toBeVisible();
      for (const id of not) await expect.soft(page.getByTestId(`tex-${id}`), `${tab} ${button} hides ${id}`).toHaveCount(0);
      await page.getByTestId(button).click();
      await expect(page.getByTestId(button)).toHaveAttribute('aria-pressed', 'false');
    }
  }
  // Keyboard, and a condition with a kind: bloody carpet only.
  await openTab(page, 'floors');
  await page.getByTestId('tex-condition-bloody').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('tex-condition-bloody')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('tex-structure-soft').click();
  await expect(page.getByTestId('tex-grid-floor').locator('.tex-card')).toHaveCount(1);
  await expect(page.getByTestId('tex-floor_carpet_bloody')).toBeVisible();
  // With a theme pack too: nothing outside the pack.
  await page.getByTestId('tex-structure-soft').click();
  await page.getByTestId('tex-condition-bloody').click();
  await page.getByTestId('tex-condition-worn').click();
  await page.getByTestId('tex-pack-horror').click();
  const horror = await page.evaluate(() => window.sfm.textures({ category: 'floor', pack: 'horror' }).map((x) => x.id));
  const shown = await page
    .getByTestId('tex-grid-floor')
    .locator('.tex-card')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice(4)));
  expect(shown.length).toBeGreaterThan(0);
  for (const id of shown) expect(horror, id).toContain(id);
  await page.getByTestId('tex-pack-horror').click();
  await page.getByTestId('tex-condition-worn').click();
  expect(errors).toEqual([]);
});

test('a texture says what it looks like in a short sentence on hover, for the mouse and screen readers', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await openTab(page, 'floors');
  const polished = page.getByTestId('tex-floor_concrete_polished');
  await expect(polished).toHaveAttribute('aria-description', 'Grey polished concrete, smooth, glossy and sealed. For showrooms and warehouses.');
  await expect(polished).toHaveAttribute(
    'data-tip',
    'Grey polished concrete, smooth, glossy and sealed. For showrooms and warehouses. Click to paint, or drag onto the map.',
  );
  await expect(page.getByTestId('tex-floor_concrete')).toHaveAttribute('aria-description', 'Grey concrete floor, cracked and stained.');
  // Nothing to add to the name: the name.
  await expect(page.getByTestId('tex-floor_grate')).toHaveAttribute('data-tip', 'Metal Grating. Click to paint, or drag onto the map.');
  await polished.hover();
  await expect(page.getByText('Grey polished concrete, smooth, glossy and sealed.', { exact: false }).first()).toBeVisible();
  // No tag lists anywhere: sentences, in every texture tab.
  for (const tab of ['walls', 'floors', 'ceilings'] as const) {
    await openTab(page, tab);
    const tips = await page
      .getByTestId('sidebar')
      .locator('.tex-card[aria-description]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('aria-description')!));
    expect(tips.length, tab).toBeGreaterThan(20);
    for (const t of tips) expect(t, tab).toMatch(/^[A-Z][^·]*\.$/);
  }
  expect(errors).toEqual([]);
});

test('at 1100 × 760 the Floors tab shows textures without scrolling, its filters one labelled line each', async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1100, height: 760 });
  await start(page);
  for (const tab of ['floors', 'ceilings', 'walls'] as const) {
    await openTab(page, tab);
    const first = page
      .getByTestId(`tex-grid-${tab === 'walls' ? 'wall' : tab === 'floors' ? 'floor' : 'ceiling'}`)
      .locator('.tex-card')
      .first();
    await expect(first, tab).toBeInViewport({ ratio: 1 });
    const rows = page.locator('.tex-filters .lib-packs');
    for (const row of await rows.all()) {
      await expect(row).toHaveAttribute('aria-label', /.+/);
      expect((await row.boundingBox())!.height, tab).toBeLessThan(40);
    }
  }
  // A button out of sight in its row is still reached: the row scrolls to it.
  await openTab(page, 'floors');
  await page.getByTestId('tex-structure-organic').click();
  await expect(page.getByTestId('tex-structure-organic')).toBeInViewport();
  await expect(page.getByTestId('tex-floor_flesh')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('floors-1100.png') });
  expect(errors).toEqual([]);
});

test('Shift+double-click adds a room to the selection, and "Apply to selected rooms" paints them all in one undo step', async ({ page }) => {
  const errors = collectErrors(page);
  await twoRooms(page);
  await page.keyboard.press('v');
  await pickRoom(page, 9, 9);
  const one = await floorsSelected(page);
  expect(one).toBe(36);
  await pickRoom(page, 21, 9, true);
  expect(await floorsSelected(page)).toBe(72);
  const before = { a: await looks(page, 9, 9), b: await looks(page, 21, 9) };
  // Floors: pick a texture, then apply it to both rooms.
  await openTab(page, 'floors');
  await page.getByTestId('tex-floor_wood').click();
  await page.getByTestId('tex-apply-rooms').click();
  expect((await looks(page, 9, 9)).floor).toBe('floor_wood');
  expect((await looks(page, 21, 9)).floor).toBe('floor_wood');
  expect((await looks(page, 12, 12)).floor).toBe('floor_wood');
  expect((await page.evaluate(() => window.sfm.history().undo)).at(-1)).toMatch(/^Floor: /);
  await page.keyboard.press('Control+z');
  expect(await looks(page, 9, 9)).toEqual(before.a);
  expect(await looks(page, 21, 9)).toEqual(before.b);
  // Walls from the texture's own right-click menu: the walls round both rooms, nothing else.
  await openTab(page, 'walls');
  const wall = await page.evaluate(() => window.sfm.textures({ category: 'wall' }).find((t) => t.id !== window.sfm.getCell(6, 6)!.wall)!.id);
  await page.getByTestId(`tex-${wall}`).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Apply to the selected rooms' }).click();
  expect((await looks(page, 9, 9)).wall).toBe(wall);
  expect((await looks(page, 21, 9)).wall).toBe(wall);
  expect(await page.evaluate(() => window.sfm.getCell(13, 13)!.wall)).toBe(wall);
  expect((await looks(page, 9, 9)).floor).toBe(before.a.floor);
  await page.keyboard.press('Control+z');
  expect(await looks(page, 9, 9)).toEqual(before.a);
  // With nothing selected the button cannot be pressed, and says how to select rooms.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tex-apply-rooms')).toBeDisabled();
  await expect(page.getByTestId('tex-apply-rooms')).toHaveAttribute('data-tip', /double-click a room/);
  expect(errors).toEqual([]);
});

test('Replace everywhere… swaps a texture on this map or on every map, in one undo step', async ({ page }) => {
  const errors = collectErrors(page);
  await twoRooms(page);
  const second = await page.evaluate(() => {
    const first = window.sfm.getLevel()!.id;
    const id = window.sfm.addMap('empty', 'Second');
    window.sfm.switchMap(id);
    window.sfm.createRoom(4, 4, 6, 6);
    window.sfm.switchMap(first);
    return id;
  });
  const old = (await looks(page, 9, 9)).floor;
  const floorOn = (map: string) =>
    page.evaluate(
      (m) =>
        window.sfm
          .getProject()!
          .levels.find((l) => l.id === m)!
          .floors[0].cells.filter((c) => c.kind === 'floor')
          .map((c) => c.floor),
      map,
    );
  const firstId = await page.evaluate(() => window.sfm.getLevel()!.id);
  // From the Floors tab: this map only.
  await openTab(page, 'floors');
  await page.getByTestId('tex-replace-all').click();
  const dialog = page.getByTestId('replace-texture-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('replace-texture-part')).toHaveValue('floor');
  await expect(page.getByTestId('replace-texture-from')).toHaveValue(old);
  await expect(page.getByTestId('replace-texture-from').locator('option').first()).toContainText('(72 cells)');
  await page.getByTestId('replace-texture-to').click();
  await page.getByTestId('tex-option-floor_wood').click();
  await page.getByTestId('replace-texture-go').click();
  await expect(dialog).toHaveCount(0);
  expect(new Set(await floorOn(firstId))).toEqual(new Set(['floor_wood']));
  expect(new Set(await floorOn(second))).toEqual(new Set([old]));
  await page.keyboard.press('Control+z');
  expect(new Set(await floorOn(firstId))).toEqual(new Set([old]));
  // From the command palette, with the keyboard: every map.
  await command(page, 'replace a texture everywhere');
  await expect(dialog).toBeVisible();
  await page.getByTestId('replace-texture-where').selectOption('all');
  await page.getByTestId('replace-texture-to').click();
  await page.getByTestId('tex-option-floor_wood').click();
  await page.getByTestId('replace-texture-go').focus();
  await page.keyboard.press('Enter');
  expect(new Set(await floorOn(firstId))).toEqual(new Set(['floor_wood']));
  expect(new Set(await floorOn(second))).toEqual(new Set(['floor_wood']));
  const undo = await page.evaluate(() => window.sfm.history().undo);
  expect(undo.at(-1)).toMatch(/^Replace /);
  await page.keyboard.press('Control+z');
  expect(new Set(await floorOn(firstId))).toEqual(new Set([old]));
  expect(new Set(await floorOn(second))).toEqual(new Set([old]));
  // Ceilings too, and the same texture on both sides cannot be chosen.
  await page.getByTestId('tex-replace-all').click();
  await page.getByTestId('replace-texture-part').selectOption('ceiling');
  const ceiling = await page.getByTestId('replace-texture-from').inputValue();
  await page.getByTestId('replace-texture-to').click();
  await page.getByTestId(`tex-option-${ceiling}`).click();
  await expect(page.getByTestId('replace-texture-go')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("Restyle rooms… gives the selected rooms a style's floor, ceiling and walls, furniture only when ticked; Reset to default puts them back", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await twoRooms(page);
  const lab = await page.evaluate(() => window.sfm.roomPresets().find((p) => p.id === 'lab')!);
  const plain = await looks(page, 21, 9);
  const things = () => page.evaluate(() => window.sfm.things().length);
  const count = await things();
  await page.keyboard.press('v');
  await pickRoom(page, 9, 9);
  await page.getByTestId('prop-restyle').click();
  const dialog = page.getByTestId('restyle-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('restyle-count')).toContainText('The selected room gets');
  await page.getByTestId('restyle-style').selectOption('lab');
  await expect(page.getByTestId('restyle-furniture')).not.toBeChecked();
  await page.getByTestId('restyle-go').click();
  expect(await looks(page, 9, 9)).toEqual({ floor: lab.floor, ceiling: lab.ceiling, wall: lab.wall });
  expect(await looks(page, 21, 9)).toEqual(plain);
  expect(await things()).toBe(count);
  expect((await page.evaluate(() => window.sfm.history().undo)).at(-1)).toBe(`Room style: ${lab.name.toLowerCase()}`);
  await page.keyboard.press('Control+z');
  expect(await looks(page, 9, 9)).toEqual(plain);
  // Only the floor, with its furniture: from the command palette, keyboard only.
  await command(page, 'restyle the selected rooms');
  await expect(dialog).toBeVisible();
  await page.getByTestId('restyle-style').selectOption('lab');
  await page.getByTestId('restyle-ceiling').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('restyle-ceiling')).not.toBeChecked();
  await page.getByTestId('restyle-wall').focus();
  await page.keyboard.press('Space');
  await page.getByTestId('restyle-furniture').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('restyle-furniture')).toBeChecked();
  await page.getByTestId('restyle-go').focus();
  await page.keyboard.press('Enter');
  expect(await looks(page, 9, 9)).toEqual({ ...plain, floor: lab.floor });
  expect(await things()).toBeGreaterThan(count);
  await page.keyboard.press('Control+z');
  expect(await looks(page, 9, 9)).toEqual(plain);
  expect(await things()).toBe(count);
  // Reset to default, from the map's right-click menu (Shift+right-click while right-click erases).
  await page.evaluate(() => window.sfm.applyRoomStyle({ x: 21, y: 9 }, 'lab'));
  expect((await looks(page, 21, 9)).floor).toBe(lab.floor);
  await page.keyboard.press('Escape');
  const p = await cellPoint(page, 21, 9);
  await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.keyboard.up('Shift');
  await page.getByRole('menuitem', { name: 'Reset this room to default textures' }).click();
  expect(await looks(page, 21, 9)).toEqual(plain);
  expect((await page.evaluate(() => window.sfm.history().undo)).at(-1)).toBe('Reset room textures');
  // And from the Properties panel.
  await page.evaluate(() => window.sfm.applyRoomStyle({ x: 9, y: 9 }, 'lab'));
  await pickRoom(page, 9, 9);
  await page.getByTestId('prop-reset-textures').click();
  expect(await looks(page, 9, 9)).toEqual(plain);
  expect(errors).toEqual([]);
});

test('room looks are kept after save, reload and export to web', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await twoRooms(page);
  const lab = await page.evaluate(() => window.sfm.roomPresets().find((p) => p.id === 'lab')!);
  await page.keyboard.press('v');
  await pickRoom(page, 9, 9);
  await page.getByTestId('prop-restyle').click();
  await page.getByTestId('restyle-style').selectOption('lab');
  await page.getByTestId('restyle-go').click();
  await pickRoom(page, 21, 9);
  await openTab(page, 'ceilings');
  await page.getByTestId('tex-ceil_wood').click();
  await page.getByTestId('tex-apply-rooms').click();
  const want = { a: { floor: lab.floor, ceiling: lab.ceiling, wall: lab.wall }, b: { ...(await looks(page, 21, 9)), ceiling: 'ceil_wood' } };
  expect(await looks(page, 9, 9)).toEqual(want.a);
  expect(await looks(page, 21, 9)).toEqual(want.b);
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.reload();
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  if (await page.getByTestId('home').isVisible()) await page.evaluate((p) => window.sfm.openProject(p), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await looks(page, 9, 9)).toEqual(want.a);
  expect(await looks(page, 21, 9)).toEqual(want.b);
  // Export a web page, and read it back: the game file holds the same rooms.
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = test.info().outputPath('room-looks.html');
  await download.saveAs(file);
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('import-input').setInputFiles(file);
  // The game is this same project: kept as a copy beside it.
  await page.getByRole('button', { name: 'Import as a copy' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect.poll(() => page.evaluate((p) => window.sfm.getProject()!.id !== p, id)).toBe(true);
  expect(await looks(page, 9, 9)).toEqual(want.a);
  expect(await looks(page, 21, 9)).toEqual(want.b);
  expect(errors).toEqual([]);
});

test('every creature genre shows all its creatures at once, quickly; the last can be scrolled to and searched', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await start(page);
  await openTab(page, 'enemies');
  const genres = await page
    .getByTestId('creature-packs')
    .locator('button')
    .evaluateAll((b) => b.map((x) => x.getAttribute('data-testid')!.slice('creature-pack-'.length)));
  expect(genres.length).toBeGreaterThan(5);
  const grid = page.getByTestId('creature-grid');
  const timings: string[] = [];
  for (const g of genres.filter((x) => x !== 'all')) {
    const want = await page.evaluate(
      (p) =>
        window.sfm
          .creatures({ pack: p })
          .map((c) => c.type)
          .sort(),
      g,
    );
    // From pressing the genre to every card on screen.
    const ms = await page.evaluate(async (p) => {
      const t0 = performance.now();
      (document.querySelector(`[data-testid="creature-pack-${p}"]`) as HTMLButtonElement).click();
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      return performance.now() - t0;
    }, g);
    timings.push(`${g} ${want.length}: ${Math.round(ms)} ms`);
    await expect(page.getByTestId(`creature-pack-${g}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(grid.getByRole('button', { name: /^Show all/ }), g).toHaveCount(0);
    const shown = (await grid.locator('.thing-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice(6)))).sort();
    expect(shown, g).toEqual(want);
    expect(ms, `${g}: ${want.length} cards`).toBeLessThan(2500);
  }
  test.info().annotations.push({ type: 'genre timings', description: timings.join('; ') });
  // The biggest genre: its last creature can be scrolled to (its picture loads then), and found by search.
  const counts = await page.evaluate(
    (gs) => gs.map((p) => window.sfm.creatures({ pack: p }).length),
    genres.filter((x) => x !== 'all'),
  );
  const big = genres.filter((x) => x !== 'all')[counts.indexOf(Math.max(...counts))];
  await page.getByTestId(`creature-pack-${big}`).click();
  const last = grid.locator('.thing-card').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect(last.locator('img')).toHaveAttribute('data-loaded', 'yes');
  const type = (await last.getAttribute('data-testid'))!.slice(6);
  const name = await page.evaluate((t) => window.sfm.creatures().find((c) => c.type === t)!.name, type);
  await page.getByTestId('things-enemies-search').fill(name);
  await expect(page.getByTestId(`thing-${type}`)).toBeVisible();
  // All genres again: big groups show their first dozen, and "Show all" really shows all.
  await page.getByTestId('things-enemies-search').fill('');
  await page.getByTestId('creature-pack-all').click();
  await expect(page.getByTestId('thing-grid-enemies').locator('.thing-card')).toHaveCount(9);
  const groupId = await grid
    .locator('section')
    .filter({ has: page.getByRole('button', { name: /^Show all/ }) })
    .first()
    .getAttribute('data-testid');
  const section = page.getByTestId(groupId!);
  const more = section.getByRole('button', { name: /^Show all/ });
  const n = Number(/Show all (\d+)/.exec((await more.textContent()) ?? '')?.[1]);
  expect(await section.locator('.thing-card').count()).toBe(12);
  await more.click();
  await expect(section.locator('.thing-card')).toHaveCount(n);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- the weapon library in the editor

test('a library weapon: found by search, placed, picked up in a playtest, started with, its damage changed, kept after saving and reloading', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await start(page);
  const all = await page.evaluate(() => window.sfm.weapons().length);
  const w = await page.evaluate(() => {
    const list = window.sfm.weapons({ kind: 'firearm' });
    const x = list.find((p) => p.group === 'Pistols') ?? list[0];
    return { id: x.id, type: x.type, name: x.name, group: x.group, damage: x.numbers.damage };
  });
  // The Weapons tab: the game's own weapons, then the whole weapon library.
  await openTab(page, 'weapons');
  await expect(page.getByTestId('weapon-library-grid').locator('.thing-card')).toHaveCount(all);
  await expect(page.getByTestId('thing-weapon_pistol')).toBeVisible();
  // Search by name: the card is there, with its picture.
  await page.getByTestId('things-weapons-search').fill(w.name.toLowerCase());
  const card = page.getByTestId(`thing-${w.type}`);
  await expect(card).toBeVisible();
  await expect.poll(() => card.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  // Kind and group narrow the library; a kind it is not hides it.
  await page.getByTestId('weapon-kind-melee').click();
  await expect(card).toHaveCount(0);
  await page.getByTestId('weapon-kind-melee').click();
  await page.getByTestId('things-weapons-search').fill('');
  await page.getByTestId('weapon-group').selectOption(w.group);
  await expect(card).toBeVisible();
  const inGroup = await page.evaluate((g) => window.sfm.weapons({ group: g }).length, w.group);
  await expect(page.getByTestId('weapon-library-grid').locator('.thing-card')).toHaveCount(inGroup);
  await expect(page.getByTestId('thing-weapon_pistol'), 'a library group shows only library weapons').toHaveCount(0);
  await page.getByTestId('weapon-group').selectOption('');
  // Place its pickup two cells from the player start.
  const spot = await page.evaluate(() => {
    const ps = window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'player_start')!;
    const [sx, sy] = [Math.floor(ps.x), Math.floor(ps.y)];
    for (const [dx, dy] of [
      [2, 0],
      [0, 2],
      [-2, 0],
      [0, -2],
    ])
      if (window.sfm.getCell(sx + dx, sy + dy)?.kind === 'floor') return { x: sx + dx, y: sy + dy };
    return null;
  });
  expect(spot).not.toBeNull();
  await card.click();
  await clickCell(page, spot!.x, spot!.y);
  await expect.poll(() => page.evaluate((t) => window.sfm.getLevel()!.floors[0].things.filter((x) => x.type === t).length, w.type)).toBe(1);
  // Playtest: not held at the start; walking onto the pickup gives it.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.state()!.owned as string[])).not.toContain(w.id);
  await page.evaluate((s) => {
    window.sfm.play.teleport(s.x + 0.5, s.y + 0.5);
    window.sfm.play.simulate({}, 0.3);
  }, spot!);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.owned as string[])).toContain(w.id);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('play-view')).toBeHidden();
  // Game settings → Weapons: search every weapon, tick Start with, change the damage.
  await page.getByTestId('sidebar').getByRole('button', { name: 'Game settings' }).click();
  await expect(page.getByTestId('gs-weapons')).toBeVisible();
  await expect(page.getByTestId(`gs-weapon-${w.id}`), "the game's own weapons are shown first").toHaveCount(0);
  await page.getByTestId('gs-weapons-search').fill(w.name);
  const row = page.getByTestId(`gs-weapon-${w.id}`);
  await expect(row).toBeVisible();
  await expect(page.getByTestId(`gs-weapon-${w.id}-damage`)).toHaveValue(String(w.damage));
  await page.getByTestId(`gs-weapon-${w.id}-start`).check();
  await page.getByTestId(`gs-weapon-${w.id}-damage`).fill('77');
  await page.getByTestId(`gs-weapon-${w.id}-damage`).press('Enter');
  await expect(page.getByTestId('gs-start-weapons')).toContainText(w.name);
  const mine = () =>
    page.evaluate((id) => (window.sfm.gameSettings().weapons as Record<string, { damage: number; start: boolean } | undefined>)[id] ?? null, w.id);
  expect(await mine()).toMatchObject({ damage: 77, start: true });
  // "Library weapons in use" lists it without a search.
  await page.getByTestId('gs-weapons-search').fill('');
  await page.getByTestId('gs-weapons-show').selectOption('used');
  await expect(row).toBeVisible();
  // Back to its own numbers: nothing is stored for it.
  await page.getByTestId(`gs-weapon-${w.id}-damage`).fill(String(w.damage));
  await page.getByTestId(`gs-weapon-${w.id}-damage`).press('Enter');
  await page.getByTestId(`gs-weapon-${w.id}-start`).uncheck();
  await expect.poll(mine).toBeNull();
  await page.getByTestId(`gs-weapon-${w.id}-start`).check();
  await page.getByTestId(`gs-weapon-${w.id}-damage`).fill('77');
  await page.getByTestId(`gs-weapon-${w.id}-damage`).press('Enter');
  await expect.poll(mine).toMatchObject({ damage: 77, start: true });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('gs-weapons')).toHaveCount(0);
  // Playtest: held from the start.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.owned as string[])).toContain(w.id);
  await page.evaluate(() => window.sfm.play.stop());
  // Save, reload: the pickup and the numbers are kept.
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await mine()).toMatchObject({ damage: 77, start: true });
  expect(await page.evaluate((t) => window.sfm.getLevel()!.floors[0].things.filter((x) => x.type === t).length, w.type)).toBe(1);
  await openTab(page, 'weapons');
  await page.getByTestId('sidebar').getByRole('button', { name: 'Game settings' }).click();
  await page.getByTestId('gs-weapons-show').selectOption('used');
  await expect(page.getByTestId(`gs-weapon-${w.id}-damage`)).toHaveValue('77');
  await expect(page.getByTestId(`gs-weapon-${w.id}-start`)).toBeChecked();
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- stairs: drag, fit, remove (as in Doom mapping)

const STAIR_SHOTS = process.env.SFM_SHOTS ?? 'test-results/stairs-shots';

/** Floor heights along a row (a word for cells that are not floor), on the floor being edited or floor `f`. */
async function stairRow(page: Page, y: number, x0: number, x1: number, f?: number) {
  return page.evaluate(
    ([y, x0, x1, f]) => {
      const level = window.sfm.getLevel()!;
      const floor = f === -1 ? level.floors.find((fl) => window.sfm.floors().find((x) => x.current)!.id === fl.id)! : level.floors[f];
      const out: (number | string)[] = [];
      for (let x = x0; x <= x1; x++) {
        const c = floor.cells[y * floor.width + x];
        out.push(c.kind === 'floor' ? (c.floor === 'open' ? 'opening' : c.floorHeight) : c.kind);
      }
      return out;
    },
    [y, x0, x1, f ?? -1] as const,
  );
}

/** A low room (x 5..12), a room four steps higher (x 20..25) and a corridor between them along y = 7. */
async function twoHeights(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Stairs', 'empty');
    sfm.createRoom(4, 4, 10, 8);
    sfm.createRoom(19, 4, 8, 8, { floorHeight: 4 });
    sfm.connect({ x: 12, y: 7 }, { x: 20, y: 7 });
    sfm.placePlayerStart(6, 7, 0);
    sfm.setView({ zoom: 30, x: 20, y: 20 });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Drag the Stairs tool from one cell to another with the mouse; a screenshot of the preview before letting go. */
async function dragStairs(page: Page, from: [number, number], to: [number, number], shot?: string) {
  await page.keyboard.press('s');
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  if (shot) await page.screenshot({ path: `${STAIR_SHOTS}/${shot}` });
  await page.mouse.up();
}

test('stairs dragged between two rooms fit themselves; right-click → Remove stairs leaves walkable floor, and undo brings them back', async ({ page }) => {
  const errors = collectErrors(page);
  await twoHeights(page);
  // No settings: the optional extras stay folded away.
  await page.keyboard.press('s');
  await expect(page.getByTestId('opt-stairs-dir')).toHaveCount(0);
  await expect(page.getByTestId('opt-stairs-more')).toBeVisible();
  await dragStairs(page, [13, 7], [19, 7], 'after-1-drag-preview.png');
  expect(await stairRow(page, 7, 12, 20)).toEqual([0, 0, 0, 0, 1, 2, 3, 4, 4]);
  expect(await problemIds(page)).not.toContain('stairs-dead-end');

  // Right-click a stair (right-click erase is off): "Remove stairs" comes first.
  await clickCell(page, 17, 7, { button: 'right' });
  const menu = page.locator('.context-menu');
  await expect(menu).toBeVisible();
  await expect(menu.locator('button').first()).toHaveText(/^Remove stairs/);
  await page.screenshot({ path: `${STAIR_SHOTS}/after-2-menu-on-stair.png` });
  await menu.getByRole('menuitem', { name: /^Remove stairs/ }).click();
  // Plain floor at the low room's height: nothing turned into empty space. ARCH-5: the top stair (x 19, drawn level
  // with the high room) goes back to 0 too since GEO-4 (no one-cell ledge in the corridor), as the next test says.
  expect(await stairRow(page, 7, 12, 20)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 4]);
  await page.screenshot({ path: `${STAIR_SHOTS}/after-3-removed.png` });
  await page.keyboard.press('Control+z');
  expect(await stairRow(page, 7, 12, 20)).toEqual([0, 0, 0, 0, 1, 2, 3, 4, 4]);
  expect(errors).toEqual([]);
});

test('the right-click eraser, Del and Erase take stairs back to plain floor first; erasing again makes empty space; a click selects the whole staircase', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await twoHeights(page);
  await dragStairs(page, [13, 7], [19, 7]);
  const built = [0, 0, 0, 0, 1, 2, 3, 4, 4];
  // The corridor was all at 0 up to the high room (x 20): the top stair (x 19, drawn level with the room)
  // goes back to 0 too. Before GEO-4 it stayed at 4, a one-cell ledge in the corridor.
  const flat = [0, 0, 0, 0, 0, 0, 0, 0, 4];

  // The right-click eraser: once flattens, again erases that cell.
  await page.getByTestId('right-erase').click();
  await clickCell(page, 16, 7, { button: 'right' });
  expect(await stairRow(page, 7, 12, 20)).toEqual(flat);
  await page.screenshot({ path: `${STAIR_SHOTS}/after-4-right-erase-flat.png` });
  await clickCell(page, 16, 7, { button: 'right' });
  expect(await stairRow(page, 7, 12, 20)).toEqual([0, 0, 0, 0, 'empty', 0, 0, 0, 4]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await stairRow(page, 7, 12, 20)).toEqual(built);
  await page.getByTestId('right-erase').click();

  // The Select tool: a click on a stair selects the staircase, and Properties says what it is.
  await page.keyboard.press('v');
  await clickCell(page, 17, 7);
  await expect(page.getByTestId('properties').locator('.panel-head h2')).toHaveText('Stairs');
  await expect(page.getByTestId('stairs-summary')).toHaveText('Stairs: 4 steps, height 0 → 4');
  // They join two rooms: turned around they would reach neither.
  await expect(page.getByTestId('stairs-turn')).toBeDisabled();
  await page.screenshot({ path: `${STAIR_SHOTS}/after-5-selected-stairs.png` });
  await page.getByTestId('map-canvas').focus();
  await page.keyboard.press('Delete');
  expect(await stairRow(page, 7, 12, 20)).toEqual(flat);
  await page.keyboard.press('Delete');
  expect(await stairRow(page, 7, 12, 20)).toEqual([0, 0, 0, 0, 'empty', 'empty', 'empty', 'empty', 4]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await stairRow(page, 7, 12, 20)).toEqual(built);

  // Erase this cell (the menu) does the same.
  await clickCell(page, 16, 7, { button: 'right' });
  await page
    .locator('.context-menu')
    .getByRole('menuitem', { name: /^Erase this cell/ })
    .click();
  expect(await stairRow(page, 7, 12, 20)).toEqual(flat);
  // Remove stairs in Properties, on stairs in a room that can be turned around.
  await page.keyboard.press('Control+z');
  await page.evaluate(() => window.sfm.createStairs({ x: 6, y: 9 }, { x: 10, y: 9 }));
  await page.keyboard.press('v');
  await clickCell(page, 8, 9);
  await expect(page.getByTestId('stairs-summary')).toHaveText('Stairs: 5 steps, height 0 → 5');
  await page.getByTestId('stairs-turn').click();
  expect(await stairRow(page, 9, 5, 11)).toEqual([0, 5, 4, 3, 2, 1, 0]);
  await page.getByTestId('stairs-remove').click();
  expect(await stairRow(page, 9, 5, 11)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  await page.keyboard.press('Control+z');
  expect(await stairRow(page, 9, 5, 11)).toEqual([0, 5, 4, 3, 2, 1, 0]);
  expect(errors).toEqual([]);
});

test('a drag too short says how to fix it; the floor brush left on "Opening" never makes stairs of holes', async ({ page }) => {
  const errors = collectErrors(page);
  await twoHeights(page);
  await page.evaluate(() => window.sfm.createRoom(19, 4, 8, 8, { floorHeight: 8 }));
  // Eight steps up in two cells cannot be climbed even at the steepest (two steps a stair).
  await dragStairs(page, [18, 7], [19, 7], 'after-6-too-short.png');
  await expect(page.getByTestId('toasts')).toContainText('Too short: start 2 cells further back');
  expect(await stairRow(page, 7, 18, 19)).toEqual([0, 0]);
  // ACC-2: the floor brush is Opening (left from cutting a stairwell): the stairs still get solid floor.
  await openTab(page, 'floors');
  await page.getByTestId('tex-search').fill('opening');
  await page.getByTestId('tex-open').click();
  await page.getByTestId('tex-search').fill('');
  await page.locator('[data-tool="stairs"]').click();
  await dragStairs(page, [13, 7], [19, 7]);
  expect(await stairRow(page, 7, 12, 20)).toEqual([0, 1, 2, 3, 5, 6, 7, 8, 8]);
  expect(await problemIds(page)).not.toContain('open-pit');
  expect(errors).toEqual([]);
});

test('stairs to the floor above: no settings, an opening is cut, the player walks up and down with the keys; from Floor 2 the floor below shows them and a right-click removes them', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Two storeys', 'empty');
    sfm.createRoom(2, 2, 22, 10);
    sfm.addFloor('top');
    sfm.switchFloor(1);
    sfm.createRoom(2, 2, 22, 10);
    sfm.switchFloor(0);
    sfm.placePlayerStart(4, 4, 0);
    sfm.setView({ zoom: 30, x: 20, y: 20 });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await dragStairs(page, [4, 8], [15, 8], 'after-7-drag-to-floor-2.png');
  expect(await stairRow(page, 8, 3, 16, 0)).toEqual([0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0]);
  // Floor 2: an opening over the stairs, floor where they land.
  expect(await stairRow(page, 8, 12, 16, 1)).toEqual(['opening', 'opening', 'opening', 0, 0]);
  const serious = await page.evaluate(() =>
    window.sfm
      .problems()
      .filter((p) => p.severity !== 'info')
      .map((p) => p.id),
  );
  expect(serious).toEqual([]);

  // Walk up to Floor 2 and back down with the W key.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.state()!.frames)) ?? 0).toBeGreaterThan(5);
  const walk = async (angle: number, done: (s: { x: number; z: number; floor: number }) => boolean) => {
    await page.evaluate((a) => window.sfm.play.face(a), angle);
    await page.keyboard.down('w');
    await expect.poll(async () => done(await page.evaluate(() => window.sfm.play.state()!)), { timeout: 15_000 }).toBe(true);
    await page.keyboard.up('w');
    return page.evaluate(() => window.sfm.play.state()!);
  };
  await page.evaluate(() => window.sfm.play.teleport(3.5, 8.5, 0));
  const up = await walk(0, (s) => s.z >= 9.9 && s.x > 16);
  expect(up.floor).toBe(1);
  const down = await walk(180, (s) => s.z <= 0.1 && s.x < 6);
  expect(down.floor).toBe(0);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // From Floor 2 the stairs below are outlined, and a right-click there removes them.
  await page.evaluate(() => window.sfm.switchFloor(1));
  await expect(page.getByTestId('layer-below')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: `${STAIR_SHOTS}/after-8-floor-2-shows-stairs-below.png` });
  await clickCell(page, 9, 8, { button: 'right' });
  const item = page.locator('.context-menu').getByRole('menuitem', { name: /^Remove stairs \(from Ground floor\)/ });
  await expect(item).toBeVisible();
  await page.screenshot({ path: `${STAIR_SHOTS}/after-9-floor-2-menu.png` });
  await item.click();
  expect(await stairRow(page, 8, 3, 16, 0)).toEqual(Array(13).fill(0).concat([0]));
  // The opening was only there for the stairs: it is floor again.
  expect(await stairRow(page, 8, 12, 16, 1)).toEqual([0, 0, 0, 0, 0]);
  await page.screenshot({ path: `${STAIR_SHOTS}/after-10-floor-2-removed.png` });
  await page.keyboard.press('Control+z');
  expect(await stairRow(page, 8, 3, 16, 0)).toEqual([0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0]);
  expect(await stairRow(page, 8, 12, 16, 1)).toEqual(['opening', 'opening', 'opening', 0, 0]);
  // Show floor below is a switch, kept after a reload.
  await page.getByTestId('layer-below').click();
  await expect(page.getByTestId('layer-below')).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({ path: `${STAIR_SHOTS}/after-11-floor-2-below-off.png` });
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect(page.getByTestId('layer-below')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('layer-below').click();
  expect(errors).toEqual([]);
});

test('an older project with stairs to a second floor opens, and its stairs are removed from either floor', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  // The courtyard house template's stairs were built as before: no extra data marks them.
  await page.evaluate(async () => {
    await window.sfm.newProject('Older stairs', 'courtyard-house');
    await window.sfm.save();
  });
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    window.sfm.switchFloor(0);
    window.sfm.setView({ zoom: 26, x: 0, y: -380 });
  });
  expect(await stairRow(page, 28, 8, 14, 0)).toEqual([0, 2, 4, 6, 8, 10, 0]);
  await clickCell(page, 11, 28, { button: 'right' });
  await page
    .locator('.context-menu')
    .getByRole('menuitem', { name: /^Remove stairs/ })
    .click();
  expect(await stairRow(page, 28, 8, 14, 0)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  // The stairwell's opening upstairs is closed again.
  expect(await stairRow(page, 28, 9, 13, 1)).toEqual([0, 0, 0, 0, 0]);
  await page.keyboard.press('Control+z');
  expect(await stairRow(page, 28, 9, 13, 1)).toEqual(['opening', 'opening', 'opening', 'opening', 0]);
  // From the floor above as well.
  await page.evaluate(() => window.sfm.switchFloor(1));
  await clickCell(page, 10, 28, { button: 'right' });
  await page
    .locator('.context-menu')
    .getByRole('menuitem', { name: /^Remove stairs \(from / })
    .click();
  expect(await stairRow(page, 28, 8, 14, 0)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- the Level Exit tool, under Player Start

/** Hold W (facing `angle`) until the map-complete screen shows. */
async function walkToExit(page: Page, angle: number): Promise<void> {
  await page.evaluate((a) => window.sfm.play.face(a), angle);
  await page.keyboard.down('w');
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.up('w');
}

/** Click through story slides, episode cards and "episode complete" until map `id` is being played. */
async function untilMap(page: Page, id: string): Promise<void> {
  for (let i = 0; i < 16; i++) {
    const sc = await page.evaluate(() => window.sfm.shell.screen());
    const at = await page.evaluate(() => window.sfm.shell.position()?.levelId ?? null);
    if (sc === 'play' && at === id && (await page.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2))) return;
    if (sc === 'episode-done') await page.getByTestId('episode-done-go').click();
    else if (sc !== 'play') await page.evaluate(() => window.sfm.shell.skipStory());
    await page.waitForTimeout(300);
  }
  expect(await page.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(id);
}

test('the Level Exit tool under Player Start puts exits on open floor, the map check asks for one, and walking onto it goes on to the next episode, then the ending (also exported)', async ({
  page,
  browser,
}) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  const A = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Start to exit', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.setView({ zoom: 30, x: 20, y: 20 });
    return sfm.getProject()!.levels[0].id;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // The tool comes right after Player Start, with X as its key.
  const order = await page.locator('[data-testid="tool-strip"] [data-tool]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tool')));
  expect(order.slice(order.indexOf('start'), order.indexOf('start') + 2)).toEqual(['start', 'exit']);
  await page.locator('[data-tool="start"]').click();
  await clickCell(page, 6, 8);
  // No exit yet: the map check says so plainly.
  const noExit = await page.evaluate(() => window.sfm.problems().find((p) => p.id === 'no-exit'));
  expect(noExit?.message).toBe("No exit: the player can't finish this map.");
  expect(noExit?.hint).toContain('Level Exit');
  await page.keyboard.press('x');
  await expect(page.locator('[data-tool="exit"]')).toHaveAttribute('aria-pressed', 'true');
  const exits = () =>
    page.evaluate(() =>
      window.sfm
        .getLevel()!
        .floors[0].things.filter((t) => t.type === 'exit')
        .map((t) => [t.x, t.y]),
    );
  // Not in a wall, not in empty space: the usual plain message.
  await clickCell(page, 4, 8);
  await expect(page.getByTestId('toasts')).toContainText('Objects cannot go inside a wall');
  await clickCell(page, 1, 1);
  await expect(page.getByTestId('toasts')).toContainText('Nothing is built there yet');
  expect(await exits()).toEqual([]);
  await clickCell(page, 12, 8);
  expect(await exits()).toEqual([[12.5, 8.5]]);
  expect(await problemIds(page)).not.toContain('no-exit');
  // A click on it selects it; a drag moves it.
  await dragCells(page, [12, 8], [16, 8]);
  expect(await exits()).toEqual([[16.5, 8.5]]);
  // Several exits are allowed; right-click → Delete takes one away.
  await clickCell(page, 20, 10);
  expect(await exits()).toHaveLength(2);
  await clickCell(page, 20, 10, { button: 'right' });
  await page
    .locator('.context-menu')
    .getByRole('menuitem', { name: /^Delete level exit/ })
    .click();
  expect(await exits()).toEqual([[16.5, 8.5]]);
  await page.screenshot({ path: `${STAIR_SHOTS}/exit-1-start-and-exit-on-the-map.png` });

  // Map B, the only map of episode 2, gets its start and exit with the tool strip too.
  const ids = await page.evaluate((A) => {
    const sfm = window.sfm;
    const B = sfm.addMap('empty', 'Map B');
    sfm.createRoom(4, 4, 20, 10);
    sfm.setView({ zoom: 30, x: 20, y: 20 });
    return { A, B };
  }, A);
  await page.locator('[data-tool="start"]').click();
  await clickCell(page, 6, 8);
  await page.locator('[data-tool="exit"]').click();
  await clickCell(page, 14, 8);
  const camp = await page.evaluate(({ A, B }) => {
    const sfm = window.sfm;
    const e1 = sfm.story.addEpisode('Episode One', [A]);
    const e2 = sfm.story.addEpisode('Episode Two', [B]);
    const c = sfm.story.addCampaign('Two chapters', [e1, e2]);
    sfm.switchMap(A);
    return c;
  }, ids);

  // Play map A, walk onto its exit with the keyboard, "Map complete", Next: map B of episode 2.
  await page.getByTestId('play-button').click();
  // Map A is the first map of episode One: its title card comes first, as players see it.
  await expect(page.getByTestId('episode-card-title')).toHaveText('Episode One');
  await page.getByTestId('episode-card-go').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  await walkToExit(page, 0);
  await expect(page.getByTestId('play-done')).toContainText('Map complete');
  await page.screenshot({ path: `${STAIR_SHOTS}/exit-2-map-complete.png` });
  await page.getByTestId('play-next').click();
  await untilMap(page, ids.B);
  // The last map: its exit gives the ending.
  await walkToExit(page, 0);
  await expect(page.getByTestId('play-done')).toContainText('You finished the game!');
  await expect(page.getByTestId('play-next')).toHaveCount(0);
  await page.screenshot({ path: `${STAIR_SHOTS}/exit-3-the-end.png` });
  await page.getByTestId('play-done-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();

  // The same in the exported game (Export → web page), opened from disk with no network.
  const out = resolve('.agents/fix-editor/exports');
  mkdirSync(out, { recursive: true });
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-target').selectOption(`campaign:${camp}`);
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(out, `level-exit-${Date.now()}.html`);
  await download.saveAs(file);
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await untilMap(game, ids.A);
  await walkToExit(game, 0);
  await expect(game.getByTestId('play-done')).toContainText('Map complete');
  await game.getByTestId('play-next').click();
  await untilMap(game, ids.B);
  await walkToExit(game, 0);
  await expect(game.getByTestId('play-done')).toContainText('You finished the game!');
  await game.screenshot({ path: `${STAIR_SHOTS}/exit-4-exported-game-the-end.png` });
  expect(gameErrors).toEqual([]);
  await ctx.close();
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- stairs and exits: the harder cases

/** What a row of cells is: a height, or what stands there (door, window or lift with its height; opening, wall, empty). */
async function cellsRow(page: Page, y: number, x0: number, x1: number, f = 0) {
  return page.evaluate(
    ([y, x0, x1, f]) => {
      const floor = window.sfm.getLevel()!.floors[f];
      const out: (number | string)[] = [];
      for (let x = x0; x <= x1; x++) {
        const c = floor.cells[y * floor.width + x];
        const what = c.door ? 'door' : c.window ? 'window' : c.lift ? 'lift' : '';
        out.push(c.kind !== 'floor' ? c.kind : c.floor === 'open' ? 'opening' : what ? `${what}${c.floorHeight}` : c.floorHeight);
      }
      return out;
    },
    [y, x0, x1, f] as const,
  );
}

test('a door, a window or a lift in a staircase is no stair: the summary counts only stairs, and Remove stairs leaves them as they are', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Not stairs', 'empty');
    sfm.createRoom(2, 2, 22, 12);
    sfm.placePlayerStart(20, 3, 0);
    sfm.setView({ zoom: 30, x: 20, y: 20 });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  for (const y of [5, 8, 11]) await dragStairs(page, [4, y], [11, y]);
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.setLift([{ x: 7, y: 5 }], { to: 0 });
    // A door and a window go in a wall across the stairs.
    sfm.paint([7, 8, 9, 10, 11, 12].map((y) => ({ x: 7, y })), 'wall');
    sfm.placeDoor(7, 8);
    sfm.placeWindow(7, 11);
  });
  expect(await cellsRow(page, 5, 3, 12)).toEqual([0, 1, 2, 3, 'lift4', 5, 6, 7, 8, 0]);
  expect((await cellsRow(page, 8, 3, 12))[4]).toMatch(/^door[1-9]/);
  expect((await cellsRow(page, 11, 3, 12))[4]).toMatch(/^window[1-9]/);
  // The Select tool on a stair: three steps up to the lift, not eight.
  await page.keyboard.press('v');
  await clickCell(page, 5, 5);
  await expect(page.getByTestId('stairs-summary')).toHaveText('Stairs: 3 steps, height 0 → 3');
  for (const y of [5, 8, 11]) {
    const before = await cellsRow(page, y, 3, 12);
    await clickCell(page, 5, y, { button: 'right' });
    await page
      .locator('.context-menu')
      .getByRole('menuitem', { name: /^Remove stairs/ })
      .click();
    // The three stairs go; what is in the middle, and the stairs past it, stay.
    expect(await cellsRow(page, y, 3, 12), `row ${y}`).toEqual([0, 0, 0, 0, ...before.slice(4)]);
  }
  expect(errors).toEqual([]);
});

test('the floor below is drawn on the floor above: its stairs show violet where they are, and the switch hides it', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Below', 'empty');
    sfm.createRoom(2, 2, 22, 10);
    sfm.addFloor('top');
    sfm.switchFloor(1);
    sfm.createRoom(2, 2, 22, 10);
    sfm.switchFloor(0);
    sfm.placePlayerStart(4, 4, 0);
    sfm.setView({ zoom: 30, x: 20, y: 20 });
  });
  await dragStairs(page, [4, 8], [15, 8]);
  await page.evaluate(() => window.sfm.switchFloor(1));
  /** The colour on the map at the middle of a cell. */
  const pixel = (x: number, y: number) =>
    page.evaluate(
      ([x, y]) => {
        const c = document.querySelector<HTMLCanvasElement>('[data-testid="map-canvas"]')!;
        const k = c.width / c.clientWidth;
        const v = window.sfm.getView();
        const d = c.getContext('2d')!.getImageData(Math.floor((v.x + (x + 0.3) * v.zoom) * k), Math.floor((v.y + (y + 0.3) * v.zoom) * k), 1, 1).data;
        return { r: d[0], g: d[1], b: d[2] };
      },
      [x, y] as const,
    );
  await expect(page.getByTestId('layer-below')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(300);
  // Over the lower stairs (where this floor is solid floor) and over a plain part of the room.
  const stairsOn = await pixel(7, 8);
  const plainOn = await pixel(7, 5);
  await page.getByTestId('layer-below').click();
  await expect(page.getByTestId('layer-below')).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(300);
  const stairsOff = await pixel(7, 8);
  const violet = (p: { r: number; g: number; b: number }) => p.b - p.g;
  expect(violet(stairsOn), 'violet over the stairs below').toBeGreaterThan(violet(stairsOff) + 20);
  expect(violet(stairsOn), 'only where the stairs are').toBeGreaterThan(violet(plainOn) + 20);
  await page.getByTestId('layer-below').click();
  expect(errors).toEqual([]);
});

test('stairs dragged down from the higher room fit like stairs dragged up, and a drag into an opening comes up through it', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Down and through', 'empty');
    sfm.createRoom(4, 4, 10, 8);
    sfm.createRoom(19, 4, 8, 8, { floorHeight: 4 });
    sfm.connect({ x: 12, y: 7 }, { x: 20, y: 7 });
    sfm.placePlayerStart(6, 7, 0);
    sfm.setView({ zoom: 30, x: 20, y: 20 });
  });
  // From the doorway of the high room back along the corridor: the preview says down, and nothing is dug into the high room.
  await page.keyboard.press('s');
  const a = await cellPoint(page, 20, 7);
  const b = await cellPoint(page, 13, 7);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 9 });
  await page.screenshot({ path: `${STAIR_SHOTS}/after-12-downhill-preview.png` });
  await page.mouse.up();
  const r = await cellsRow(page, 7, 12, 22);
  expect(r.slice(8)).toEqual([4, 4, 4]);
  expect(r.slice(1, 8).filter((h) => typeof h === 'number' && h > 0 && h < 4).length).toBeGreaterThan(0);
  await expect(page.getByTestId('toasts')).not.toContainText('Too short');
  // Too short downhill says to drag further, which works.
  await page.keyboard.press('Control+z');
  await dragStairs(page, [20, 7], [19, 7]);
  await expect(page.getByTestId('toasts')).toContainText('drag 1 cell further');
  await dragStairs(page, [20, 7], [18, 7]);
  expect((await cellsRow(page, 7, 18, 20)).every((h) => typeof h === 'number')).toBe(true);
  expect(await cellsRow(page, 7, 20, 22)).toEqual([4, 4, 4]);

  // Stairs inside an opening cut in Floor 2 come up through it onto the floor past it.
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Through the opening', 'empty');
    sfm.createRoom(2, 2, 22, 12);
    sfm.addFloor('top');
    sfm.switchFloor(1);
    sfm.createRoom(2, 2, 22, 12);
    sfm.paint(
      [10, 11, 12, 13, 14].map((x) => ({ x, y: 8 })),
      'floor',
      'open',
    );
    sfm.switchFloor(0);
    sfm.placePlayerStart(4, 4, 0);
    sfm.setView({ zoom: 28, x: 20, y: 20 });
  });
  await dragStairs(page, [10, 8], [14, 8], 'after-13-stairs-in-opening.png');
  expect(await cellsRow(page, 8, 9, 15, 0)).toEqual([0, 2, 4, 6, 8, 10, 0]);
  expect(
    await page.evaluate(() =>
      window.sfm
        .problems()
        .filter((p) => p.severity !== 'info')
        .map((p) => p.id),
    ),
  ).toEqual([]);
  expect(errors).toEqual([]);
});

test('a Level Exit is not put on the player start (it would end the map at once), and an exit dragged onto it is a map problem', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Exit and start', 'empty');
    sfm.createRoom(3, 3, 20, 10);
    sfm.setView({ zoom: 28, x: 20, y: 20 });
  });
  await page.keyboard.press('p');
  await clickCell(page, 6, 7);
  await page.keyboard.press('x');
  await clickCell(page, 6, 7);
  await expect(page.getByTestId('toasts')).toContainText('The player starts here');
  const exits = () => page.evaluate(() => window.sfm.getLevel()!.floors[0].things.filter((t) => t.type === 'exit').length);
  expect(await exits()).toBe(0);
  // Put down elsewhere, then dragged onto the start: the map check says so before Play.
  await clickCell(page, 14, 7);
  expect(await exits()).toBe(1);
  await dragCells(page, [14, 7], [6, 7]);
  const p = await page.evaluate(() => window.sfm.problems().find((q) => q.id === 'exit-at-start'));
  expect(p?.message).toContain('right where the player starts');
  await page.screenshot({ path: `${STAIR_SHOTS}/after-14-exit-on-start-problem.png` });
  expect(errors).toEqual([]);
});

test('Game settings → Weapons: Esc in a number box puts the number back (the next Esc closes), and Ctrl+Z on a Start tick box undoes it', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'Weapon keys');
  await page.evaluate(() => window.sfm.setTool('select'));
  await openTab(page, 'weapons');
  await page.getByTestId('sidebar').getByRole('button', { name: 'Game settings' }).click();
  await page.getByTestId('game-settings-tabs').getByRole('radio', { name: 'Weapons' }).click();
  await expect(page.getByTestId('gs-weapons')).toBeVisible();
  const damage = page.getByTestId('gs-weapon-pistol-damage');
  const was = await damage.inputValue();
  await damage.fill('999');
  await damage.press('Escape');
  await expect(damage).toHaveValue(was);
  await expect(page.getByTestId('gs-weapons')).toBeVisible();
  expect(await page.evaluate(() => (window.sfm.gameSettings().weapons as Record<string, { damage: number }>).pistol?.damage)).toBe(Number(was));
  // Ctrl+Z on a tick box undoes the tick (the search stays).
  await page.getByTestId('gs-weapons-search').fill('shotgun');
  const tick = page.getByTestId('gs-weapon-shotgun-start');
  const ticked = await tick.isChecked();
  await tick.click();
  await expect(tick).toBeChecked({ checked: !ticked });
  await page.keyboard.press('Control+z');
  await expect(tick).toBeChecked({ checked: ticked });
  await expect(page.getByTestId('gs-weapons-search')).toHaveValue('shotgun');
  await page.getByTestId('gs-weapons-search').blur();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('gs-weapons')).toHaveCount(0);
  expect(errors).toEqual([]);
});
