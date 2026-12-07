/**
 * The editor never loses work and never gets stuck: unsaved drawings ask before
 * they are thrown away, typing is kept on Esc, Ctrl+S and tab close, "Pick doors"
 * and "Drag an area on the map" end cleanly, keys work after a switch or slider,
 * +/− on mixed values, Esc in name boxes and menus, paste and drag onto walls,
 * and the layout at in-between window sizes.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { cell, cellPoint, clickCell, collectErrors, dragCells, newProject, openTab } from './helpers';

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
