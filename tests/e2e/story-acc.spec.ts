/**
 * Rows the acceptance tester logged while building "THE SIGNAL BELOW", and episode-wide events:
 * - ACC-1: a new episode starts with the map being edited, not every map in the project;
 * - ACC-3: a key can be hidden until an event shows it (editor, Playtest and the exported game);
 * - ACC-4: an objective's object list holds only what an objective can be about, suited to its goal, with a search,
 *   documents by their title;
 * - an episode's own events (Story tab → Story for: the episode) run on each of its maps, in a co-op game too, where
 *   story items of another episode stay out as they do alone ("Plays in").
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/story-acc';
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/story-acc-${name}.png` });

/** A new project with one room (start at 6,8 facing east, an exit at 20,8); more maps the same way. */
async function rooms(page: Page, names: string[]): Promise<string[]> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  const ids = await page.evaluate(async (names) => {
    const sfm = window.sfm;
    await sfm.newProject('Acceptance rows', 'empty');
    const out: string[] = [];
    names.forEach((n, i) => {
      if (i > 0) sfm.addMap('empty', n);
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(20, 8, 'exit');
      out.push(sfm.getLevel()!.id);
    });
    return out;
  }, names);
  await expect(page.getByTestId('editor')).toBeVisible();
  return ids;
}

test('ACC-1: New episode starts with the map being edited; the next one starts empty while that map is in an episode', async ({ page }) => {
  const errors = collectErrors(page);
  const [, second] = await rooms(page, ['First', 'Second']);
  await page.evaluate((id) => window.sfm.switchMap(id), second);
  await openTab(page, 'campaigns');
  await page.getByTestId('episode-new').click();
  const maps = page.getByTestId('episode-maps').locator('.ordered-name');
  await expect(maps).toHaveCount(1);
  expect(await page.evaluate(() => window.sfm.getProject()!.episodes[0].levels)).toEqual([second]);
  await shot(page, 'acc1-new-episode');
  await page.getByTestId('episode-done').click();
  await page.getByTestId('episode-new').click();
  await expect(page.getByTestId('episode-dialog')).toBeVisible();
  await expect(maps).toHaveCount(0);
  await page.getByTestId('episode-done').click();
  expect(await page.evaluate(() => window.sfm.getProject()!.episodes.map((e) => e.levels.length))).toEqual([1, 0]);
  expect(errors).toEqual([]);
});

/** On the key's cell: no key until the event (2 seconds in) shows it, then it is picked up. */
async function hiddenKeyPlays(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  const before = await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(14.5, 8.5);
    return window.sfm.play.simulate({}, 0.5).keys;
  });
  expect(before).not.toContain('red');
  const after = await page.evaluate(() => window.sfm.play.simulate({}, 2.5).keys);
  expect(after).toContain('red');
}

test('ACC-3: a key can be hidden until an event shows it, in Playtest and in the exported game', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await rooms(page, ['Vault']);
  await openTab(page, 'objects');
  await page.getByTestId('thing-key_red').click();
  await clickCell(page, 14, 8);
  await expect(page.getByTestId('prop-hidden')).not.toBeChecked();
  await page.getByTestId('properties').getByText('In the map from the start').click();
  await expect(page.getByTestId('prop-hidden')).toBeChecked();
  await shot(page, 'acc3-hidden-key');
  const key = await page.evaluate(() => window.sfm.things().find((t) => t.type === 'key_red')!.id);
  expect(await page.evaluate((id) => window.sfm.problems().some((p) => p.id === `hidden-never-shown:${id}`), key)).toBe(true);
  await page.evaluate((id) => window.sfm.story.addEvent('Reward', { kind: 'time', seconds: 2 }, [{ do: 'show', thing: id }]), key);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity === 'error' || p.id.startsWith('hidden-never-shown')))).toEqual([]);

  await page.getByTestId('play-button').click();
  await hiddenKeyPlays(page);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // The exported game, opened from the file offline.
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const out = resolve(test.info().project.outputDir, 'story-acc');
  mkdirSync(out, { recursive: true });
  const file = resolve(out, `vault-${Date.now()}.html`);
  await download.saveAs(file);
  expect(errors).toEqual([]);

  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await hiddenKeyPlays(game);
  expect(gameErrors).toEqual([]);
  await ctx.close();
});

test('ACC-4: an objective lists only what suits its goal, in groups, documents by title, with a search', async ({ page }) => {
  const errors = collectErrors(page);
  await rooms(page, ['Offices']);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const doc = sfm.story.addDocument('Doc 7', { title: 'Personal journal', text: 'Day one.' });
    sfm.placeThing(9, 11, 'document', { props: { doc } });
    for (const x of [8, 10, 12, 14, 16, 18]) sfm.placeThing(x, 6, 'enemy_zombie');
    sfm.placeThing(10, 9, 'key_red');
    sfm.placeThing(12, 9, 'npc', { props: { name: 'Dr. Iris' } });
    for (const x of [14, 16, 18]) sfm.placeThing(x, 11, 'barrel');
  });
  await page.keyboard.press('v');
  await page.keyboard.press('Escape');
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('HUD').click();
  await page.getByTestId('gs-objective-add').click();
  const pick = page.getByTestId('gs-objective-thing-0');
  const options = () => pick.locator('option').allInnerTexts();

  // Defeat an enemy: the six zombies only (no barrels, no key, no person).
  await page.getByTestId('gs-objective-goal-0').selectOption('kill');
  expect((await options()).slice(1)).toEqual(['Zombie · 8,6', 'Zombie · 10,6', 'Zombie · 12,6', 'Zombie · 14,6', 'Zombie · 16,6', 'Zombie · 18,6']);
  // Read: the document, by its title.
  await page.getByTestId('gs-objective-goal-0').selectOption('read');
  expect((await options()).slice(1)).toEqual(['Personal journal (document) · 9,11']);
  // Get to an object: every group (nine), barrels left out; a search finds the journal.
  await page.getByTestId('gs-objective-goal-0').selectOption('reach');
  const all = (await options()).slice(1);
  expect(all.length).toBe(9);
  expect(all.some((o) => /barrel/i.test(o))).toBe(false);
  expect(await pick.locator('optgroup').evaluateAll((g) => g.map((x) => x.getAttribute('label')))).toEqual([
    'Enemies',
    'People',
    'Keys',
    'Documents and computers',
  ]);
  await page.getByTestId('gs-objective-thing-0-search').fill('journal');
  expect((await options()).slice(1)).toEqual(['Personal journal (document) · 9,11']);
  await pick.selectOption({ label: 'Personal journal (document) · 9,11' });
  await shot(page, 'acc4-objective-search');
  expect(await page.evaluate(() => window.sfm.getLevel()!.story.objectives?.[0]?.thing)).toBe(
    await page.evaluate(() => window.sfm.things().find((t) => t.type === 'document')!.id),
  );
  expect(errors).toEqual([]);
});

test("an episode's own event (Story for: the episode) runs on each of its maps, alone and in co-op", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const [first, second] = await rooms(page, ['Gate', 'Yard']);
  await page.evaluate(([a, b]) => window.sfm.story.addEpisode('Night', [a, b]), [first, second]);
  await openTab(page, 'story');
  await page.getByTestId('story-map-pick').selectOption({ label: 'Episode: Night' });
  await expect(page.getByTestId('story-where')).toContainText('The episode Night (2 maps)');
  await page.getByTestId('story-episode-events-new').click();
  await expect(page.getByTestId('event-episode-note')).toBeVisible();
  // Nothing of one map: no area, door or object triggers; no doors, showing, hiding or cutscenes.
  const triggers = await page
    .getByTestId('event-trigger')
    .locator('option')
    .evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  expect(triggers.sort()).toEqual(['all_killed', 'finish', 'flag', 'start', 'time']);
  const actions = await page
    .getByTestId('event-add-kind')
    .locator('option')
    .evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  for (const mapOnly of ['door', 'show', 'hide', 'cutscene']) expect(actions).not.toContain(mapOnly);
  await page.getByTestId('event-add-kind').selectOption('message');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-text').fill('Night falls.');
  await page.getByTestId('event-action-0-text').press('Enter');
  await shot(page, 'episode-event');
  await page.getByTestId('story-event-done').click();
  expect(await page.evaluate(() => window.sfm.getProject()!.episodes[0].story?.events.map((e) => e.actions))).toEqual([
    [{ do: 'message', text: 'Night falls.' }],
  ]);
  // Not on the maps' own lists.
  expect(await page.evaluate(() => window.sfm.getProject()!.levels.map((l) => l.story.events.length))).toEqual([0, 0]);

  // Play the second map (further into the episode: straight in): the episode's event runs there.
  await page.getByTestId('story-map-pick').selectOption({ label: 'Yard' });
  expect(await page.evaluate(() => window.sfm.getLevel()!.name)).toBe('Yard');
  // Yard also opens a log that plays only in another episode ("Day"): in Night it does not open.
  await page.evaluate(() => {
    const sfm = window.sfm;
    const day = sfm.story.addEpisode('Day', []);
    const log = sfm.story.addDocument('Day log', { title: 'Day log', text: 'Sunny.' });
    sfm.story.setScope(log, day);
    sfm.story.addEvent('Read the log', { kind: 'start' }, [{ do: 'document', id: log }]);
  });
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-message')).toContainText('Night falls.', { timeout: 15_000 });
  await page.waitForTimeout(1000);
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // The same in a co-op game with a bot.
  await page.evaluate(() => window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } } as never));
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  // Spec 1 §6: Co-op has its own title screen entry, and the map is picked from cards.
  await page.getByTestId('title-coop').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill('Tester');
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  await page.getByTestId('mp-map').getByRole('radio', { name: 'Yard' }).click();
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect(page.getByTestId('play-message')).toContainText('Night falls.', { timeout: 15_000 });
  await shot(page, 'episode-event-coop');
  await page.waitForTimeout(1000);
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  expect(errors).toEqual([]);
});
