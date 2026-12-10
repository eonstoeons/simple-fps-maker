/**
 * UX round: library search (every word, plurals, other words, closest
 * matches, search on the object tabs), the labelled library rail and "My
 * files", the Story tab order, built-in decorations in the Properties panel,
 * "Fix it" on common problems, and the story checks.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, openTab, problemIds } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/ux-library-shots';

/** An empty project with one room: inside is x 5…16, y 5…10. */
async function oneRoom(page: Page, name: string, start = true): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(
    async ([name, start]) => {
      const sfm = window.sfm;
      await sfm.newProject(name as string, 'empty');
      sfm.createRoom(4, 4, 14, 8);
      if (start) sfm.placePlayerStart(6, 7, 0);
    },
    [name, start] as const,
  );
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Show the Problems panel (clicking it while it shows would hide it). */
async function showProblems(page: Page): Promise<void> {
  const tab = page.getByTestId('bottom-tab-problems');
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

const cards = (page: Page, grid: string) => page.getByTestId(grid).locator('.thing-card, .tex-card');

test('library search: every word, plurals, other words and the closest matches, on every tab', async ({ page }) => {
  const errors = collectErrors(page);
  await oneRoom(page, 'Search');

  await openTab(page, 'decorations');
  await page.getByTestId('deco-search').fill('military crates');
  for (const id of ['deco_crate', 'deco_crates', 'deco_ammo_crates']) await expect(page.getByTestId(`deco-${id}`)).toBeVisible();
  await expect(page.getByTestId('deco-deco_barrel')).toBeHidden();
  await expect(page.getByTestId('deco-close')).toBeHidden();
  await page.getByTestId('sidebar').screenshot({ path: `${SHOTS}/ul-search-military-crates.png` });
  await page.getByTestId('deco-search').fill('');

  // Textures: nothing has all three words, so the closest come up, and say so.
  await openTab(page, 'walls');
  await page.getByTestId('tex-search').fill('rusty hospital door');
  await expect(page.getByTestId('tex-close')).toBeVisible();
  for (const id of ['door_cell', 'door_hospital', 'door_hospital_old']) await expect(page.getByTestId(`tex-${id}`)).toBeVisible();
  await expect(page.getByTestId('tex-door_scifi')).toBeHidden();
  await page.getByTestId('sidebar').screenshot({ path: `${SHOTS}/ul-search-closest.png` });
  await page.getByTestId('tex-search').fill('dark industrial');
  await expect(page.getByTestId('tex-wall_riveted')).toBeVisible();
  await expect(page.getByTestId('tex-wall_lab')).toBeHidden();
  await page.getByTestId('tex-search').fill('zzzz');
  await expect(page.getByText('No built-in textures with that name.')).toBeVisible();
  await expect(page.getByTestId('tex-close')).toBeHidden();
  await page.getByTestId('tex-search').fill('');

  // Weapons: 28 at first; a search keeps only the matching group.
  await openTab(page, 'weapons');
  await expect(cards(page, 'thing-grid-weapons')).toHaveCount(28);
  await page.getByTestId('things-weapons-search').fill('crossbows');
  await expect(cards(page, 'thing-grid-weapons')).toHaveCount(8);
  await expect(page.getByTestId('thing-grid-weapons').locator('.thing-group')).toHaveText(['Crossbows']);
  await page.getByTestId('sidebar').screenshot({ path: `${SHOTS}/ul-search-weapons.png` });
  await page.getByTestId('things-weapons-search').fill('zzzz');
  await expect(page.getByTestId('things-weapons-none')).toBeVisible();
  await expect(cards(page, 'thing-grid-weapons')).toHaveCount(0);

  await openTab(page, 'enemies');
  await page.getByTestId('things-enemies-search').fill('spider');
  await expect(cards(page, 'thing-grid-enemies')).toHaveCount(1);
  await expect(page.getByTestId('thing-enemy_skitter')).toBeVisible();

  await openTab(page, 'objects');
  await page.getByTestId('things-objects-search').fill('keycard');
  await expect(cards(page, 'thing-grid-objects')).toHaveCount(3);
  // A searched card still places its object.
  await page.getByTestId('thing-key_blue').click();
  await clickCell(page, 10, 7);
  expect(await page.evaluate(() => window.sfm.things().filter((t) => t.type === 'key_blue').length)).toBe(1);

  await openTab(page, 'powerups');
  await page.getByTestId('things-powerups-search').fill('health');
  expect(await cards(page, 'thing-grid-powerups').count()).toBeGreaterThan(0);

  await openTab(page, 'story');
  await page.getByTestId('things-story-search').fill('computer');
  await expect(cards(page, 'thing-grid-story')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('sidebar: words under the rail icons fit at 1280 × 720, "Files / Creation Studio", and the Story tab starts with events', async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await oneRoom(page, 'Rail');
  // Advanced mode shows every tab (13).
  await page.evaluate(() => window.sfm.setGameSettings({ multiplayer: { enabled: true } }));
  const tabs = page.getByTestId('sidebar').locator('.rail-btn');
  await expect(tabs).toHaveCount(13);
  // The rail breaks it over three lines; the words read the same.
  await expect(page.getByTestId('tab-library')).toHaveText('Files / Creation Studio');
  await expect(page.getByTestId('tab-campaigns')).toHaveText('Episodes');
  await expect(page.getByTestId('tab-walls')).toHaveText('Textures');
  // Every tab is on screen, nothing cut off, the rail does not need scrolling.
  const rail = (await page.locator('.side-rail').boundingBox())!;
  for (let i = 0; i < 13; i++) {
    const b = (await tabs.nth(i).boundingBox())!;
    expect(b.y + b.height, `tab ${i}`).toBeLessThanOrEqual(rail.y + rail.height);
    const label = tabs.nth(i).locator('.rail-label');
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `label ${i} fits`).toBe(true);
  }
  expect(await page.locator('.side-rail').evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await page.screenshot({ path: `${SHOTS}/ul-rail-1280x720.png` });

  await openTab(page, 'library');
  await expect(page.getByTestId('sidebar').locator('.panel-head h2')).toHaveText('Files / Creation Studio');

  // Story: events and dialogues come before the story objects; "New event" shows without scrolling.
  await openTab(page, 'story');
  await expect(page.getByTestId('story-events-new')).toBeInViewport();
  const events = (await page.getByTestId('story-events').boundingBox())!;
  const dialogues = (await page.getByTestId('story-dialogues').boundingBox())!;
  const objects = (await page.getByTestId('thing-grid-story').boundingBox())!;
  expect(events.y).toBeLessThan(dialogues.y);
  expect(dialogues.y).toBeLessThan(objects.y);
  await page.screenshot({ path: `${SHOTS}/ul-story-tab.png` });
  expect(errors).toEqual([]);
});

test('a built-in decoration shows its name and picture, and can be swapped for another', async ({ page }) => {
  const errors = collectErrors(page);
  await oneRoom(page, 'Deco');
  await openTab(page, 'decorations');
  await page.getByTestId('deco-deco_barrel').click();
  await clickCell(page, 10, 7);
  await page.keyboard.press('v');
  await clickCell(page, 10, 7);
  await expect(page.getByTestId('prop-deco-summary')).toContainText('Barrel: a built-in decoration');
  await expect(page.getByTestId('prop-deco-art').locator('option', { hasText: '(missing picture)' })).toHaveCount(0);
  await expect(page.getByTestId('prop-deco-art')).toHaveValue('deco_barrel');
  await page.getByTestId('editor').screenshot({ path: `${SHOTS}/ul-deco-props.png` });
  // Swap it: a candelabra is not solid, so "Solid" follows the new picture.
  await page.getByTestId('prop-deco-art').selectOption('deco_candelabra');
  await expect(page.getByTestId('prop-deco-summary')).toContainText('Candelabra');
  const deco = () => page.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'decoration')!);
  expect((await deco()).props).toEqual({ art: 'deco_candelabra' });
  expect((await page.evaluate(() => window.sfm.history().undo)).at(-1)).toBe('Change decoration');
  await page.keyboard.press('Control+z');
  expect((await deco()).props).toEqual({ art: 'deco_barrel', solid: true });
  expect(errors).toEqual([]);
});

test('problems: one click fixes a missing start, a missing key, a missing exit and a door outside a wall', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  // Two rooms joined by a corridor with a red-key door, no start, no key, no exit.
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Fixes', 'empty');
    sfm.createRoom(2, 2, 8, 8);
    sfm.createRoom(16, 2, 8, 8);
    sfm.connect({ x: 8, y: 6 }, { x: 18, y: 6 });
    sfm.placeDoor(12, 6, { key: 'red' });
  });
  await showProblems(page);
  await expect(page.getByTestId('fix-no-start')).toBeVisible();
  const steps = () => page.evaluate(() => window.sfm.history().undo.length);
  let before = await steps();

  await page.getByTestId('fix-no-start').click();
  expect(await problemIds(page)).not.toContain('no-start');
  expect(await steps()).toBe(before + 1);
  expect((await page.evaluate(() => window.sfm.history().undo)).at(-1)).toBe('Place player start');
  await expect(page.getByTestId('toasts')).toContainText('Placed the player start in the first room');
  const start = await page.evaluate(() => window.sfm.things().find((t) => t.type === 'player_start')!);
  expect(start.x).toBeGreaterThan(3);
  expect(start.x).toBeLessThan(9);

  // The red door: a key goes where the player gets to it first.
  await expect(page.getByTestId('fix-locked-no-key')).toBeVisible();
  await page.getByTestId('bottom-panel').screenshot({ path: `${SHOTS}/ul-problems-fix.png` });
  before = await steps();
  await page.getByTestId('fix-locked-no-key').click();
  expect(await steps()).toBe(before + 1);
  const key = await page.evaluate(() => window.sfm.things().find((t) => t.type === 'key_red')!);
  expect(key.x).toBeLessThan(12);
  expect(await problemIds(page)).not.toContain('locked-no-key');
  await expect(page.getByTestId('toasts')).toContainText('Placed a red key');

  // The exit: the farthest spot, in the far room now that the door opens.
  before = await steps();
  await page.getByTestId('fix-no-exit').click();
  expect(await steps()).toBe(before + 1);
  const exit = await page.evaluate(() => window.sfm.things().find((t) => t.type === 'exit')!);
  expect(exit.x).toBeGreaterThan(17);
  const ids = await problemIds(page);
  expect(ids).not.toContain('no-exit');
  expect(ids).not.toContain('exit-unreachable');
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info'))).toEqual([]);

  // A door against one wall only, not in a doorway: removed, and Undo brings it back.
  expect(await page.evaluate(() => window.sfm.placeDoor(3, 5))).toBe(true);
  await expect(page.getByTestId('fix-door-frame')).toBeVisible();
  await page.getByTestId('fix-door-frame').click();
  expect(await page.evaluate(() => window.sfm.getCell(3, 5)!.door)).toBeNull();
  expect(await problemIds(page)).not.toContain('door-frame');
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.sfm.getCell(3, 5)!.door)).not.toBeNull();
  expect(await problemIds(page)).toContain('door-frame');

  // The fixed map plays.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});

test('story checks: a hidden enemy nothing shows, an event that lost its enemy, a document with nothing to read', async ({ page }) => {
  const errors = collectErrors(page);
  await oneRoom(page, 'Story checks');
  await showProblems(page);
  const zombie = await page.evaluate(() => {
    const sfm = window.sfm;
    const id = sfm.placeThing(14, 7, 'enemy_zombie')!;
    sfm.setThingProps(id, { hidden: true });
    return id;
  });
  expect(await problemIds(page)).toContain('hidden-never-shown');
  await expect(page.getByTestId('problem-hidden-never-shown')).toContainText('A hidden zombie never appears');

  // An event shows it: fine. Then the zombie is deleted: the event points at nothing.
  const ev = await page.evaluate((id) => window.sfm.story.addEvent('Ambush', { kind: 'start' }, [{ do: 'show', thing: id }]), zombie);
  expect(await problemIds(page)).not.toContain('hidden-never-shown');
  await page.evaluate((id) => window.sfm.removeThing(id), zombie);
  await expect(page.getByTestId('problem-event-missing')).toContainText('The event "Ambush" points at an object that does not exist.');

  // A document with no document chosen, then with one.
  const note = await page.evaluate(() => window.sfm.placeThing(8, 6, 'document')!);
  await expect(page.getByTestId('problem-doc-empty')).toContainText('A document shows nothing: no document is chosen.');
  await page.getByTestId('bottom-panel').screenshot({ path: `${SHOTS}/ul-story-problems.png` });
  await page.evaluate((id) => {
    const doc = window.sfm.story.addDocument('Diary', { pages: [{ text: 'Day one.', image: null }] });
    window.sfm.setThingProps(id, { doc });
  }, note);
  expect(await problemIds(page)).not.toContain('doc-empty');

  // "Open" takes the creator to the event.
  await page.getByTestId('open-event-missing').click();
  await expect(page.getByTestId('story-event-dialog')).toBeVisible();
  void ev;
  expect(errors).toEqual([]);
});
