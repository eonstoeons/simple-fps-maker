/**
 * The owner's acceptance scenarios (the specification's section 16, A to H), each a
 * whole workflow done the way a person does it: with the mouse and keyboard where a
 * person would use them, and the sfm API only to read what happened, to stand in for
 * an AI helper (C and D), and to steer a play-test.
 */
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cell, cellPoint, clickCell, collectErrors, dragCells, newProject, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';
// Files the scenarios write and read back live in their own folder outside test-results:
// any other Playwright run empties test-results when it starts, which deleted them mid-test.
const OUT = resolve(tmpdir(), `sfm-scenarios-${process.pid}`);

async function home(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  if (await page.getByTestId('editor').isVisible()) await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByTestId('home')).toBeVisible();
}

const tool = (page: Page, id: string) => page.locator(`[data-tool="${id}"]`).click();

/** Errors and warnings from the map checker (notes left out). */
const serious = (page: Page) =>
  page.evaluate(() =>
    window.sfm
      .problems()
      .filter((p) => p.severity !== 'info')
      .map((p) => p.id.split(':')[0]),
  );

/** From the pause menu back to the editor, as a person does it. */
async function backToEditor(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function exportHtml(page: Page, name: string): Promise<string> {
  mkdirSync(OUT, { recursive: true });
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, name);
  await download.saveAs(file);
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  await page.keyboard.press('Escape');
  return file;
}

/** Pixels of a vivid magenta in a screenshot (the hands' test colour). */
async function magenta(page: Page, png: Buffer): Promise<number> {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 110 && d[i] - d[i + 1] > 70 && d[i + 2] - d[i + 1] > 60) n++;
    return n;
  }, png.toString('base64'));
}

test('A. A complete beginner: a project, rooms, a door, a weapon, an enemy, a play-test, save and export', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  await newProject(page, 'My First Game', 'empty');

  // Two rooms and a corridor, with the tools on the strip.
  await tool(page, 'room');
  await dragCells(page, [4, 4], [14, 12]);
  await dragCells(page, [22, 4], [32, 12]);
  await tool(page, 'corridor');
  await dragCells(page, [12, 8], [24, 8]);
  expect((await cell(page, 18, 8))!.kind).toBe('floor');
  // A door in the corridor.
  await tool(page, 'door');
  await clickCell(page, 18, 8);
  expect((await cell(page, 18, 8))!.door).toBeTruthy();

  // The Problems panel says what is missing and fixes it in one click.
  await expect(page.getByTestId('fix-no-start')).toBeVisible();
  await page.getByTestId('fix-no-start').click();

  // A shotgun and a zombie, picked from the library and clicked onto the map.
  await openTab(page, 'weapons');
  await page.getByTestId('thing-weapon_shotgun').click();
  await clickCell(page, 9, 6);
  await openTab(page, 'enemies');
  await page.getByTestId('thing-enemy_zombie').click();
  await clickCell(page, 27, 9);
  await expect(page.getByTestId('fix-no-exit')).toBeVisible();
  await page.getByTestId('fix-no-exit').click();
  expect(await serious(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/s-a-editor.png` });

  // Play: pick up the shotgun, open the door, walk through.
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  const run = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    const gun = window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'weapon_shotgun')!;
    p.teleport(gun.x, gun.y);
    let s = p.simulate({}, 0.2);
    const armed = s.weapon === 'shotgun';
    p.teleport(17.5, 8.5);
    p.face(0, 0);
    p.use(0.05);
    p.simulate({}, 1.2);
    s = p.simulate({ forward: 1 }, 0.6);
    return { armed, through: s.x > 19, enemies: s.enemies.length };
  });
  expect(run).toEqual({ armed: true, through: true, enemies: 1 });
  await backToEditor(page);

  // Save, then export a web page.
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  const file = await exportHtml(page, 'My First Game.html');
  expect(statSync(file).size).toBeGreaterThan(1_000_000);
  expect(errors).toEqual([]);
});

test('B. A manual creator: rooms in styles, a corridor, stairs up, textures, decorations, enemies and pickups', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  await newProject(page, 'Built By Hand', 'empty');
  await tool(page, 'room');
  // An office and a store room on the ground, a lab four steps up.
  await page.getByTestId('opt-room-style').selectOption('office');
  await dragCells(page, [4, 4], [13, 12]);
  await page.getByTestId('opt-room-style').selectOption('storage');
  await dragCells(page, [4, 18], [13, 26]);
  await page.getByTestId('opt-room-style').selectOption('lab');
  for (let i = 0; i < 4; i++) await page.getByTestId('opt-room-floor').getByRole('button', { name: 'More' }).click();
  await dragCells(page, [20, 4], [29, 12]);
  expect((await cell(page, 24, 8))!.floorHeight).toBe(4);
  for (let i = 0; i < 4; i++) await page.getByTestId('opt-room-floor').getByRole('button', { name: 'Less' }).click();

  // Corridors: office to store room, office to the lab's wall; then stairs up to the lab.
  await tool(page, 'corridor');
  await dragCells(page, [8, 11], [8, 19]);
  await dragCells(page, [11, 8], [21, 8]);
  await tool(page, 'stairs');
  await dragCells(page, [14, 8], [20, 8]);
  const steps = [];
  for (let x = 14; x <= 21; x++) steps.push((await cell(page, x, 8))!.floorHeight);
  expect(steps.at(-1)).toBe(4);
  expect(steps[0]).toBe(0);

  // Brick walls for the store room: drag the texture onto it.
  await openTab(page, 'walls');
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const at = await cellPoint(page, 8, 22);
  await page.getByTestId('tex-wall_brick').dragTo(page.getByTestId('map-canvas'), { targetPosition: { x: at.x - box.x, y: at.y - box.y } });
  expect((await cell(page, 4, 22))!.wall).toBe('wall_brick');

  // Decorations, enemies and pickups from the library.
  await openTab(page, 'decorations');
  await page.getByTestId('deco-deco_barrel').click();
  await clickCell(page, 11, 24);
  await openTab(page, 'enemies');
  await page.getByTestId('thing-enemy_zombie').click();
  await clickCell(page, 25, 6);
  await clickCell(page, 9, 23);
  await openTab(page, 'objects');
  await page.getByTestId('thing-pickup_health').click();
  await clickCell(page, 6, 20);
  await page.getByTestId('thing-ammo_shells').click();
  await clickCell(page, 6, 24);
  await page.getByTestId('thing-exit').click();
  await clickCell(page, 27, 10);
  await tool(page, 'start');
  await clickCell(page, 6, 8);
  expect(await serious(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/s-b-editor.png` });

  // Walk up the stairs into the lab, then on to the exit.
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  const run = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.setCondition(200, 200);
    p.teleport(12.5, 8.5);
    p.face(0, 0);
    let s = p.simulate({ forward: 1 }, 2.5);
    const upstairs = s.x > 21;
    p.teleport(27.5, 10.5);
    s = p.simulate({}, 0.1);
    return { upstairs, finished: s.finished };
  });
  expect(run).toEqual({ upstairs: true, finished: true });
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});

test('C. An AI creator: a helper turns a description into a map file, and it opens with Import', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  mkdirSync(OUT, { recursive: true });
  // "A research wing: an office lobby with a shotgun, a lab behind a red-key door with two
  // zombies, and a store room with health and the exit." The helper writes that as a plan
  // (tools/examples/build-level.js) and runs it the way docs/AI_GUIDE.md says.
  const sfmFile = resolve(OUT, 'Research Wing.sfm');
  const report = execFileSync(process.execPath, ['tools/sfm.mjs', 'run', 'tools/examples/build-level.js', '--out', sfmFile, '--check', '--play'], {
    encoding: 'utf8',
  });
  expect(report).toContain('no errors or warnings');
  expect(report).toContain('Can it be finished? yes');

  await home(page);
  await page.getByTestId('import-input').setInputFiles(sfmFile);
  await expect(page.getByTestId('editor')).toBeVisible();
  const map = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    const things = l.floors[0].things.map((t) => t.type);
    return { name: l.name, zombies: things.filter((t) => t === 'enemy_zombie').length, key: things.includes('key_red'), exit: things.includes('exit') };
  });
  expect(map).toEqual({ name: 'Research wing', zombies: 2, key: true, exit: true });
  expect(await serious(page)).toEqual([]);
  // The helper's work is one undo step, named for it.
  expect((await page.evaluate(() => window.sfm.history().undo)).length).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `${SHOTS}/s-c-imported.png` });
  expect(errors).toEqual([]);
});

test('D. AI and hands together: the AI builds, the owner edits by hand, the AI adds more without undoing the owner', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  await newProject(page, 'Together', 'empty');

  // 1. The AI builds a map (live, in the open editor), as one named step.
  const first = await page.evaluate(() =>
    window.sfm.batch('AI: research wing', () =>
      window.sfm.buildLevel(
        {
          name: 'Research wing',
          rooms: [
            { id: 'lobby', x: 2, y: 2, w: 10, h: 8, preset: 'office' },
            { id: 'lab', x: 16, y: 2, w: 12, h: 10, preset: 'lab' },
          ],
          links: [{ from: 'lobby', to: 'lab', door: true }],
          things: [{ type: 'enemy_zombie', room: 'lab' }],
          start: 'lobby',
          exit: 'lab',
        },
        { replace: true },
      ),
    ),
  );
  expect(first.notes).toEqual([]);
  await expect(page.getByTestId('toasts')).toContainText('AI: research wing');

  // 2. The owner adds a room by hand, joins it with a corridor, and puts a crate in it.
  await tool(page, 'room');
  await dragCells(page, [32, 2], [40, 10]);
  await tool(page, 'corridor');
  await dragCells(page, [26, 6], [34, 6]);
  await openTab(page, 'decorations');
  await page.getByTestId('deco-deco_crate').click();
  await clickCell(page, 38, 8);
  const mine = await page.evaluate(() => ({
    floor: window.sfm.getCell(36, 4)!.kind,
    crate: window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'decoration')!.id,
  }));
  expect(mine.floor).toBe('floor');
  await expect(page.getByTestId('save-status')).toHaveText(/Unsaved/);

  // 3. The AI reads the map as it is now and adds to it: an enemy in the owner's new room, health in the lobby.
  await page.evaluate(() =>
    window.sfm.batch('AI: more to fight', () => {
      const sfm = window.sfm;
      sfm.placeThing(35, 4, 'enemy_skitter', { angle: 180 });
      sfm.placeThing(4, 7, 'pickup_health');
    }),
  );
  const after = await page.evaluate(() => {
    const things = window.sfm.getLevel()!.floors[0].things;
    return {
      floor: window.sfm.getCell(36, 4)!.kind,
      crate: things.some((t) => t.type === 'decoration'),
      skitter: things.some((t) => t.type === 'enemy_skitter'),
    };
  });
  expect(after).toEqual({ floor: 'floor', crate: true, skitter: true });
  expect(await serious(page)).toEqual([]);

  // Activity says in plain words what the AI did; one Ctrl+Z takes only the AI's last step back.
  await page.getByTestId('bottom-tab-activity').click();
  // The change's own entry (Version History's 'kept Before AI or Script Change' note can land above it: RECOV).
  await expect(page.getByTestId('activity-list').locator('li').filter({ hasText: 'AI: more to fight: 2 objects on Research wing' })).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/s-d-together.png` });
  await page.keyboard.press('Control+z');
  const undone = await page.evaluate(() => {
    const things = window.sfm.getLevel()!.floors[0].things;
    return {
      floor: window.sfm.getCell(36, 4)!.kind,
      crate: things.some((t) => t.type === 'decoration'),
      skitter: things.some((t) => t.type === 'enemy_skitter'),
    };
  });
  expect(undone).toEqual({ floor: 'floor', crate: true, skitter: false });
  expect(errors).toEqual([]);
});

test('E. Finding assets: search, a big preview, place, swap, favourites, and a texture dragged onto a room', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await newProject(page, 'Assets', 'empty');
  await tool(page, 'room');
  await dragCells(page, [4, 4], [16, 14]);
  await tool(page, 'start');
  await clickCell(page, 6, 9);

  // Search the decorations, rest the pointer on one: a big picture with its name.
  await openTab(page, 'decorations');
  await page.getByTestId('deco-search').fill('crate');
  await expect(page.getByTestId('deco-deco_crate')).toBeVisible();
  await expect(page.getByTestId('deco-deco_barrel')).toBeHidden();
  await page.getByTestId('deco-deco_crate').hover();
  await expect(page.getByTestId('tip-preview')).toBeVisible();
  await expect(page.getByTestId('tip-preview').locator('img')).toBeVisible();
  await expect(page.getByTestId('tip-preview')).toContainText('Wooden crate');
  expect((await page.getByTestId('tip-preview').locator('img').boundingBox())!.width).toBeGreaterThanOrEqual(190);
  await page.screenshot({ path: `${SHOTS}/s-e-preview.png` });

  // Place it, then swap it for a barrel in the Properties panel.
  await page.getByTestId('deco-deco_crate').click();
  await clickCell(page, 12, 7);
  await expect(page.getByTestId('prop-deco-art')).toHaveValue('deco_crate');
  await page.getByTestId('prop-deco-art').selectOption('deco_barrel');
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'decoration')!.props.art)).toBe('deco_barrel');

  // A favourite goes first and gets a star.
  await page.getByTestId('deco-search').fill('');
  await page.getByTestId('deco-deco_bones').click({ button: 'right' });
  await page.getByText('Add to favourites').click();
  await expect(page.getByTestId('fav-deco_bones')).toBeVisible();
  await expect(page.getByTestId('deco-builtin-grid').locator('.tex-card').first()).toHaveAttribute('data-testid', 'deco-deco_bones');

  // Textures: search, preview (2 × 2, so the seams show), drag onto the room.
  await openTab(page, 'walls');
  await page.getByTestId('tex-search').fill('brick');
  await page.getByTestId('tex-wall_brick').hover();
  await expect(page.getByTestId('tip-preview').locator('.tip-tex')).toBeVisible();
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const at = await cellPoint(page, 10, 9);
  await page.getByTestId('tex-wall_brick').dragTo(page.getByTestId('map-canvas'), { targetPosition: { x: at.x - box.x, y: at.y - box.y } });
  expect((await cell(page, 4, 9))!.wall).toBe('wall_brick');
  expect(errors).toEqual([]);
});

test('F. A story without code: a journal, a wall computer, a locked door with its key card, and an event', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  await newProject(page, 'Story', 'empty');
  await tool(page, 'room');
  await dragCells(page, [4, 4], [14, 12]);
  await dragCells(page, [22, 4], [32, 12]);
  await tool(page, 'corridor');
  await dragCells(page, [12, 8], [24, 8]);
  await tool(page, 'start');
  await clickCell(page, 6, 8);

  // A locked door: the Door tool with "Needs key: Red".
  await tool(page, 'door');
  await page.getByTestId('tool-options').getByRole('radio', { name: 'Red' }).click();
  await clickCell(page, 18, 8);
  expect((await cell(page, 18, 8))!.door).toMatchObject({ key: 'red' });

  // The key card and the exit, from Objects.
  await openTab(page, 'objects');
  await page.getByTestId('thing-key_red').click();
  await clickCell(page, 9, 10);
  await page.getByTestId('thing-exit').click();
  await clickCell(page, 30, 10);

  // A journal page: placing it opens its window; write in it.
  await openTab(page, 'story');
  await page.getByTestId('thing-document').click();
  await clickCell(page, 8, 6);
  await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
  await page.getByTestId('doc-title-input').fill('Day 3');
  await page.getByTestId('doc-title-input').blur();
  await page.getByTestId('doc-page-text-0').fill('The red card is on the desk.');
  await page.getByTestId('doc-page-text-0').blur();
  await page.getByTestId('story-doc-done').click();

  // A wall computer, written the same way. Clicking the wall itself puts it on the floor in front, facing the wall.
  await page.getByTestId('thing-terminal').click();
  await clickCell(page, 26, 4);
  await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.things().find((t) => t.type === 'terminal'))).toMatchObject({ x: 26.5, y: 5.5, angle: 270 });
  await page.getByTestId('doc-title-input').fill('LAB LOG');
  await page.getByTestId('doc-title-input').blur();
  // A new page starts empty (its "Write the text here." is only a hint), so the computer gets real text.
  await expect(page.getByTestId('doc-page-text-0')).toHaveValue('');
  await page.getByTestId('doc-page-text-0').fill('Specimen 4 broke the glass at 02:14. Lab sealed.');
  await page.getByTestId('doc-page-text-0').blur();
  await page.getByTestId('story-doc-done').click();
  expect(await page.evaluate(() => window.sfm.getProject()!.story.documents.find((d) => d.title === 'LAB LOG')?.pages[0].text)).toBe(
    'Specimen 4 broke the glass at 02:14. Lab sealed.',
  );

  // An event: walking into the lab shows a message.
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('enter');
  await page.getByTestId('event-pick-area').click();
  await expect(page.getByTestId('pick-banner')).toBeVisible();
  await dragCells(page, [23, 5], [25, 11]);
  await expect(page.getByTestId('event-area')).toContainText('Area 3 × 7');
  await page.getByTestId('event-add-kind').selectOption('message');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-text').fill('Something moved in the dark.');
  await page.getByTestId('event-action-0-text').blur();
  await page.getByTestId('story-event-done').click();
  expect(await serious(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/s-f-story.png` });

  // Play it: read the journal, take the card, open the door, walk in: the message.
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 7.6);
    p.face(-90, 0);
    p.simulate({}, 0.1);
  });
  await expect(page.getByTestId('play-prompt')).toContainText('Read');
  await page.evaluate(() => window.sfm.play.use());
  await expect(page.getByTestId('doc-title')).toHaveText('Day 3');
  await expect(page.getByTestId('doc-reader')).toContainText('The red card is on the desk.');
  await page.getByTestId('doc-close').click();
  const run = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(9.5, 10.5);
    let s = p.simulate({}, 0.2);
    const card = s.keys.includes('red');
    p.teleport(17.5, 8.5);
    p.face(0, 0);
    p.use(0.05);
    p.simulate({}, 1.2);
    s = p.simulate({ forward: 1 }, 1.4);
    return { card, inside: s.x > 22, fired: s.story.fired.length };
  });
  expect(run).toEqual({ card: true, inside: true, fired: 1 });
  await expect(page.getByTestId('play-message')).toContainText('Something moved in the dark.');
  expect(errors).toEqual([]);
});

test('G. Recovery: save, close, reopen from the home screen, keep editing, and a reload loses nothing', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await newProject(page, 'Keep Me', 'empty');
  await tool(page, 'room');
  await dragCells(page, [4, 4], [14, 12]);
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');

  // Close it (Open another project), and open it again from the list.
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('project-grid').getByRole('button', { name: 'Open Keep Me' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect((await cell(page, 8, 8))!.kind).toBe('floor');

  // Keep going: a second room, saved; then one more change left unsaved.
  await tool(page, 'room');
  await dragCells(page, [20, 4], [28, 12]);
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await tool(page, 'start');
  await clickCell(page, 6, 8);
  await expect(page.getByTestId('save-status')).toHaveText(/Unsaved/);

  // The tab is closed by mistake (hidden, then reloaded): the project opens again with the
  // saved rooms, and the unsaved change is offered back.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByTestId('save-status')).toHaveText(/recovery copy kept/);
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await expect(page.getByTestId('recover-dialog')).toBeVisible();
  await page.getByTestId('recover-accept').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect((await cell(page, 24, 8))!.kind).toBe('floor');
  expect(await page.evaluate(() => window.sfm.things().some((t) => t.type === 'player_start'))).toBe(true);
  expect(errors).toEqual([]);
});

test('H. Export: a ready-made game with its own hand colour is exported, and the web page plays to the end', async ({ browser }) => {
  test.setTimeout(150_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await home(page);
  // One click on the home screen gives a game ready to play.
  await page.getByTestId('quick-scifi').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  // Its space suit gloves come off, and the hands are a colour of the owner's own.
  await page.evaluate(() => window.sfm.setHands({ skin: '#e030d0', gloves: 'none' }));
  const spots = await page.evaluate(() => {
    const things = window.sfm.getLevel()!.floors[0].things;
    const at = (type: string) => things.find((t) => t.type === type)!;
    return { key: [at('key_red').x, at('key_red').y], exit: [at('exit').x, at('exit').y] };
  });
  const file = await exportHtml(page, 'Sci-fi game.html');
  expect(readFileSync(file, 'latin1')).toContain('<html');

  // The exported page, opened from disk on its own: title screen, a new game, the hands, the end.
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible();
  await game.getByTestId('title-new').click();
  for (
    let i = 0;
    i < 6 &&
    (await game
      .getByTestId('story-next')
      .isVisible()
      .catch(() => false));
    i++
  )
    await game.getByTestId('story-next').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  await game.evaluate(() => window.sfm.play.simulate({}, 1));
  expect(await magenta(game, await game.screenshot())).toBeGreaterThan(300);
  await game.screenshot({ path: `${SHOTS}/s-h-exported.png` });
  const end = await game.evaluate((spots) => {
    const p = window.sfm.play;
    p.setCondition(200, 200);
    p.teleport(spots.key[0], spots.key[1]);
    p.simulate({}, 0.2);
    p.teleport(spots.exit[0], spots.exit[1]);
    return p.simulate({}, 0.3).finished;
  }, spots);
  expect(end).toBe(true);
  await expect(game.getByTestId('play-done')).toContainText('You finished the game!');
  await game.getByTestId('play-from-start').click();
  await expect(game.getByTestId('the-end')).toBeVisible();
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
  await ctx.close();
});
