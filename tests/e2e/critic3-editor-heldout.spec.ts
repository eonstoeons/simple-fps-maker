/**
 * Critic 3 (editor), held-out tests for EDT-6, 27, 28, 29, 30 and the new floor and ceiling tools.
 * Written by the critic, not the builder: each says what the owner should get. Some fail on the
 * build judged on 2026-12-06 (they prove a bug); the rest guard what was fixed.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { cellPoint, collectErrors, newProject, openTab } from './helpers';

async function start(page: Page, name = 'Held Out') {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, 'starter-room');
}

async function emptyProject(page: Page, name: string, build: string) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(
    async ([n, b]) => {
      await window.sfm.newProject(n, 'empty');
      new Function('s', b)(window.sfm);
    },
    [name, build] as const,
  );
  await expect(page.getByTestId('editor')).toBeVisible();
}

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

const look = (page: Page, x: number, y: number) =>
  page.evaluate(([px, py]) => {
    const c = window.sfm.getCell(px, py)!;
    return `${c.floor}/${c.ceiling}`;
  }, [x, y] as const);

// ---------------------------------------------------------------- 1. EDT-30 with the real creature library

test('HO1 EDT-30: every genre shows all its creatures at once, with the real built-in library', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await start(page);
  await openTab(page, 'enemies');
  const genres = await page.getByTestId('creature-packs').locator('button').evaluateAll((b) => b.map((x) => x.getAttribute('data-testid')!.replace('creature-pack-', '')));
  for (const g of genres.filter((x) => x !== 'all')) {
    await page.getByTestId(`creature-pack-${g}`).click();
    const want = await page.evaluate((p) => window.sfm.creatures({ pack: p }).length, g);
    const grid = page.getByTestId('creature-grid');
    // Picking a genre hides nothing behind "Show all" (Prehistoric showed 14 of 70, Survival 98 of 371).
    await expect.soft(grid.getByRole('button', { name: /^Show all/ }), `genre ${g}`).toHaveCount(0);
    await expect.soft(page.getByTestId('sidebar').locator('.thing-card'), `genre ${g}`).toHaveCount(want);
  }
  await page.getByTestId('creature-pack-all').click();
  await expect(page.getByTestId('thing-grid-enemies').locator('.thing-card')).toHaveCount(9);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- 2. The filters say what the picture is

test('HO2 the condition and kind buttons do not show textures of another material', async ({ page }) => {
  await start(page);
  await openTab(page, 'floors');
  // Each button, and textures it must not show (the picture is clearly something else).
  const wrong: [string, string[]][] = [
    ['tex-structure-ground', ['floor_concrete_polished', 'floor_damaged']], // "Earth & nature": grey polished concrete, broken tiles
    ['tex-structure-metal', ['floor_cathedral']], // "Metal": green and white marble lozenges
    ['tex-structure-organic', ['floor_epoxy_white', 'floor_epoxy']], // "Organic & alien": white lab epoxy
    ['tex-structure-soft', ['floor_dungeon', 'floor_grass_dead']], // "Carpet & mats": flagstones, dead grass
    ['tex-structure-stone', ['floor_concrete_cracked']], // "Stone": cracked concrete
    ['tex-condition-damaged', ['floor_perforated']], // "Damaged": clean perforated steel
  ];
  for (const [button, ids] of wrong) {
    await page.getByTestId(button).click();
    for (const id of ids) await expect.soft(page.getByTestId(`tex-${id}`), `${button} shows ${id}`).toHaveCount(0);
    await page.getByTestId(button).click();
  }
  // What each button is for is still found.
  await page.getByTestId('tex-structure-metal').click();
  await expect(page.getByTestId('tex-floor_metal')).toBeVisible();
  await page.getByTestId('tex-structure-metal').click();
  await openTab(page, 'ceilings');
  await page.getByTestId('tex-structure-organic').click();
  await expect.soft(page.getByTestId('tex-ceil_station'), '"Organic" shows the white space station ceiling').toHaveCount(0);
  await expect(page.getByTestId('tex-ceil_alien')).toBeVisible();
});

// ---------------------------------------------------------------- 3. "This room" is the whole room

test('HO3 "Restyle this room…" and "Select this room" + Apply cover the whole room, rug, centre and pool included', async ({ page }) => {
  const errors = collectErrors(page);
  // A room with a carpet rug in its middle (12 x 10 inside).
  await emptyProject(
    page,
    'Whole Room',
    `s.createRoom(2, 2, 14, 12); s.placePlayerStart(3, 3, 0);
     const cells = []; for (let x = 6; x <= 10; x++) for (let y = 5; y <= 9; y++) cells.push({ x, y });
     s.paint(cells, 'floor', s.textures({ category: 'floor', search: 'carpet' })[0].id);`,
  );
  await page.keyboard.press('v');
  const lab = await page.evaluate(() => window.sfm.roomPresets().find((p) => p.id === 'lab')!);
  const p = await cellPoint(page, 8, 7);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /Restyle this room/ }).click();
  await page.getByTestId('restyle-style').selectOption('lab');
  await page.getByTestId('restyle-go').click();
  const want = `${lab.floor}/${lab.ceiling}`;
  expect(await look(page, 8, 7)).toBe(want);
  await expect.soft.poll(() => look(page, 4, 10), 'the floor round the rug is the same room').toBe(want);
  await expect.soft.poll(() => page.evaluate(() => window.sfm.getCell(2, 2)!.wall), 'its walls').toBe(lab.wall);

  // A room the Room tool made with a room style that has a centre: double-click, then Apply.
  await page.evaluate(() => {
    window.sfm.addRoomPreset(20, 2, 14, 14, 'terraform');
  });
  const centre = await page.evaluate(() => {
    for (let y = 3; y < 15; y++) for (let x = 21; x < 33; x++) if (window.sfm.getCell(x, y)!.floor !== window.sfm.getCell(21, 8)!.floor) return { x, y };
    return null;
  });
  expect(centre, 'the style gives the room a centre of another floor').not.toBeNull();
  await page.keyboard.press('Escape');
  // "Select this room" from the right-click menu (a decoration may stand on the cell).
  const r = await cellPoint(page, 21, 8);
  await page.mouse.click(r.x, r.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /^Select this room/ }).click();
  await openTab(page, 'floors');
  await page.getByTestId('tex-floor_wood').click();
  await page.getByTestId('tex-apply-rooms').click();
  expect(await look(page, 21, 8)).toMatch(/^floor_wood\//);
  await expect.soft.poll(() => look(page, centre!.x, centre!.y), 'the centre of the room').toMatch(/^floor_wood\//);

  // A room with a shallow pool: restyled from the right-click menu, the ceiling over the pool too.
  await page.evaluate(() => {
    window.sfm.createRoom(2, 18, 14, 12);
    window.sfm.setWater({ x: 7, y: 22, w: 4, h: 4 }, { depth: 'shallow' });
  });
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.sfm.getCell(8, 23)!.ceiling)).not.toBe(lab.ceiling);
  const q = await cellPoint(page, 4, 20);
  await page.mouse.click(q.x, q.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /Restyle this room/ }).click();
  await page.getByTestId('restyle-style').selectOption('lab');
  await page.getByTestId('restyle-go').click();
  expect(await look(page, 4, 20)).toBe(want);
  await expect.soft.poll(() => page.evaluate(() => window.sfm.getCell(8, 23)!.ceiling), 'the ceiling over the pool').toBe(lab.ceiling);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- 4. The sprite sheet maker asks first

test('HO4 sprite sheet maker: Esc, Cancel and a click outside ask before frames set up are thrown away', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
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
  const sheet = page.getByTestId('sprite-sheet');
  await expect(sheet).toBeVisible();
  const grid = (await page.getByTestId('sheet-grid').boundingBox())!;
  for (let i = 0; i < 4; i++) await page.mouse.click(grid.x + ((i + 0.5) * grid.width) / 4, grid.y + grid.height / 2);
  await page.getByTestId('sheet-name').fill('My walker');
  const arts = await page.evaluate(() => window.sfm.art().length);
  await page.keyboard.press('Escape');
  await expect(sheet, 'Esc keeps the window (it asks)').toBeVisible();
  await page.mouse.click(5, 5);
  await expect(sheet, 'a click outside keeps it (it asks)').toBeVisible();
  expect(await page.evaluate(() => window.sfm.art().length)).toBe(arts);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- 5. EDT-27: Keep, Discard, Save-then-open, Back

test('HO5 EDT-27: Keep keeps every pixel and undo; "Save, then open" saves this drawing first; Back asks', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  const sheet = () => page.evaluate(async () => (await window.studio.exportSheet()).png);
  const stroke = async (dy: number) => {
    const box = (await page.getByTestId('st-canvas').boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 20 + dy);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2 + dy, { steps: 8 });
    await page.mouse.up();
  };
  await command(page, 'animation studio');
  await page.getByTestId('st-begin').click();
  await stroke(0);
  const one = await sheet();
  const dl = page.waitForEvent('download');
  await page.getByTestId('st-dl-studio').click();
  const buffer = readFileSync(await (await dl).path());
  const openFile = async () => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('st-open-file').click();
    await (await chooser).setFiles({ name: 'Other.sfmsprite', mimeType: 'application/json', buffer });
  };
  await stroke(40);
  const two = await sheet();
  expect(two).not.toBe(one);
  // Keep drawing: exactly the same drawing, and undo takes the last stroke back.
  await openFile();
  await page.getByTestId('st-keep').click();
  expect(await sheet()).toBe(two);
  await page.keyboard.press('Control+z');
  expect(await sheet()).toBe(one);
  await page.keyboard.press('Control+y');
  expect(await sheet()).toBe(two);
  // Save, then open: this drawing goes into the project, then the file opens in its place.
  const arts = await page.evaluate(() => window.sfm.art().length);
  await openFile();
  await expect(page.getByTestId('st-save-close')).toHaveText('Save, then open');
  await page.getByTestId('st-save-close').click();
  await expect(page.getByTestId('st-closing')).toBeHidden();
  expect(await page.evaluate(() => window.sfm.art().length)).toBe(arts + 1);
  expect(await sheet()).toBe(one);
  // The browser's Back button with an unsaved drawing: the browser asks.
  await stroke(80);
  let asked = '';
  page.once('dialog', async (d) => {
    asked = d.type();
    await d.dismiss();
  });
  await page.goBack({ timeout: 3000 }).catch(() => null);
  expect(asked).toBe('beforeunload');
  await expect(page.getByTestId('studio')).toBeVisible();
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- 6. EDT-6 in boxes the builder did not test, and undo

test('HO6 EDT-6: Ctrl+S mid-name in the project, episode and speaker boxes; Esc after Ctrl+S; undo after renaming', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await page.keyboard.press('v');
  await page.keyboard.press('Escape');
  const map = page.getByTestId('prop-map-name');
  const before = await map.inputValue();
  await map.click();
  await map.fill('Castle ');
  await page.keyboard.press('Control+s');
  await page.keyboard.type('Gate');
  await page.getByTestId('properties').locator('.panel-head h2').click(); // click away
  expect(await page.evaluate(() => window.sfm.getLevel()!.name)).toBe('Castle Gate');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.sfm.getLevel()!.name)).toBe(before);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+y');
  expect(await page.evaluate(() => window.sfm.getLevel()!.name)).toBe('Castle Gate');
  // Esc after Ctrl+S: what was saved stays, what was typed after is dropped.
  await map.click();
  await map.fill('Tower ');
  await page.keyboard.press('Control+s');
  await page.keyboard.type('Top');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.sfm.getLevel()!.name)).toBe('Tower');
  // The project's name, in its window.
  await page.locator('.tb-project-name').click();
  await page.locator('.modal input').first().fill('Big ');
  await page.keyboard.press('Control+s');
  await page.keyboard.type('Game');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.sfm.getProject()!.name)).toBe('Big Game');
  // An episode, left with Tab.
  await openTab(page, 'campaigns');
  await page.getByTestId('episode-new').click();
  const ep = page.getByTestId('episode-name');
  await ep.click();
  await ep.fill('Part ');
  await page.keyboard.press('Control+s');
  await page.keyboard.type('One');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => window.sfm.getProject()!.episodes.at(-1)!.name)).toBe('Part One');
  await page.keyboard.press('Escape');
  // A speaker, with Enter.
  await openTab(page, 'story');
  await page.getByTestId('story-speakers-new').click();
  const sp = page.getByTestId('speaker-name');
  await sp.click();
  await sp.fill('Old ');
  await page.keyboard.press('Control+s');
  await page.keyboard.type('Bob');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.sfm.speakers().at(-1)!.name)).toBe('Old Bob');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- 7. Three rooms, replace on every map, undo and redo

test('HO7 three rooms by Shift+double-click and the menu; apply, replace on every map; each one undo step and redo', async ({ page }) => {
  const errors = collectErrors(page);
  await emptyProject(
    page,
    'Three',
    `s.createRoom(2, 2, 8, 8); s.createRoom(12, 2, 8, 8); s.createRoom(22, 2, 8, 8); s.placePlayerStart(3, 8, 0);
     const first = s.getLevel().id; const m = s.addMap('empty', 'Second'); s.switchMap(m); s.createRoom(4, 4, 6, 6); s.switchMap(first);`,
  );
  await page.keyboard.press('v');
  await pickRoom(page, 5, 5);
  await pickRoom(page, 15, 5, true);
  const p = await cellPoint(page, 25, 5);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Add this room to the selection' }).click();
  await expect(page.locator('.prop-summary')).toContainText('108 floor');
  const ceilings = () => page.evaluate(() => [5, 15, 25].map((x) => window.sfm.getCell(x, 5)!.ceiling));
  const old = await ceilings();
  const steps = async () => (await page.evaluate(() => window.sfm.history().undo)).length;
  const n0 = await steps();
  await openTab(page, 'ceilings');
  await page.getByTestId('tex-ceil_wood').click();
  await page.getByTestId('tex-apply-rooms').click();
  expect(await ceilings()).toEqual(['ceil_wood', 'ceil_wood', 'ceil_wood']);
  expect(await steps()).toBe(n0 + 1);
  // The same again changes nothing and adds no step.
  await page.getByTestId('tex-apply-rooms').click();
  expect(await steps()).toBe(n0 + 1);
  await page.keyboard.press('Control+z');
  expect(await ceilings()).toEqual(old);
  await page.keyboard.press('Control+y');
  expect(await ceilings()).toEqual(['ceil_wood', 'ceil_wood', 'ceil_wood']);
  // Replace the floor on every map, then undo and redo it.
  const floors = () => page.evaluate(() => window.sfm.getProject()!.levels.map((l) => [...new Set(l.floors[0].cells.filter((c) => c.kind === 'floor').map((c) => c.floor))]));
  const before = await floors();
  await openTab(page, 'floors');
  await page.getByTestId('tex-replace-all').click();
  await page.getByTestId('replace-texture-where').selectOption('all');
  await page.getByTestId('replace-texture-to').click();
  await page.getByTestId('tex-option-floor_stone').click();
  await page.getByTestId('replace-texture-go').click();
  expect(await floors()).toEqual([['floor_stone'], ['floor_stone']]);
  await page.keyboard.press('Control+z');
  expect(await floors()).toEqual(before);
  await page.keyboard.press('Control+y');
  expect(await floors()).toEqual([['floor_stone'], ['floor_stone']]);
  // On a map with no rooms the dialog says so and Replace cannot be pressed.
  await page.evaluate(() => window.sfm.switchMap(window.sfm.addMap('empty', 'Empty')));
  await page.getByTestId('tex-replace-all').click();
  await expect(page.getByTestId('replace-texture-none')).toBeVisible();
  await expect(page.getByTestId('replace-texture-go')).toBeDisabled();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- 8. EDT-29 and EDT-28

test('HO8 EDT-29: the top bar at 1100 to 1440 px; EDT-28: tool letters on a drop-down pick tools, others do nothing', async ({ page }) => {
  await start(page, 'Layout Check With A Long Project Name');
  const name = page.locator('.tb-project-name');
  const check = () =>
    name.evaluate((b) => ({
      cut: b.scrollWidth > b.clientWidth + 1,
      clear: b.getBoundingClientRect().left >= document.querySelector('[data-testid=export-button]')!.getBoundingClientRect().right,
      fits: document.querySelector('.toolbar')!.scrollWidth <= document.querySelector('.toolbar')!.clientWidth + 1,
    }));
  for (const w of [1100, 1180, 1280, 1440]) {
    await page.setViewportSize({ width: w, height: 760 });
    expect(await check(), `${w} px`).toEqual({ cut: false, clear: true, fits: true });
  }
  await page.locator('.tb-project-name').click();
  await page.locator('.modal input').first().fill('The Extremely Long And Rather Silly Name Of My Very First Horror Shooter Game Ever');
  await page.keyboard.press('Enter');
  for (const w of [1100, 1180, 1280, 1440]) {
    await page.setViewportSize({ width: w, height: 760 });
    const r = await check();
    expect(r.clear && r.fits, `${w} px, very long name`).toBe(true);
  }
  // A closed drop-down: "r" picks the Room tool and leaves the weather alone; "n" does nothing.
  await page.setViewportSize({ width: 1600, height: 940 });
  await page.keyboard.press('Escape');
  const weather = page.getByTestId('prop-weather');
  const value = await weather.inputValue();
  await weather.focus();
  await page.keyboard.press('n');
  await page.keyboard.press('r');
  await expect(page.locator('.tool-btn.on')).toHaveAttribute('data-tool', 'room');
  expect(await weather.inputValue()).toBe(value);
  await weather.focus();
  await page.keyboard.press('v');
  await expect(page.locator('.tool-btn.on')).toHaveAttribute('data-tool', 'select');
  expect(await weather.inputValue()).toBe(value);
});
