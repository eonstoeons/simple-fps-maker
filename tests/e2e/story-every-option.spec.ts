/**
 * Every "When…" and every "…do this" of the event window, set up the way an owner does it (clicks and typing in the
 * editor, nothing written through sfm) and seen working in Playtest (sfm only drives the player and reads the game).
 * Then a smaller set in an exported game, opened from the file offline.
 *
 * The map is the Two Rooms template: room 1 (x 7…16, y 17…25, the player starts at 9, 21 facing east), a corridor
 * (y 21, x 16…23), stairs up (x 24…27), the door at 28, 21 and room 2 (x 29…40, y 14…28).
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, dragCells, newProject, openTab } from './helpers';

test.use({ actionTimeout: 15_000 });

/** Type into a box and leave it (story windows keep what was typed when the box is left). */
async function type(page: Page, testId: string, text: string): Promise<void> {
  await page.getByTestId(testId).fill(text);
  await page.getByTestId(testId).blur();
}

/** A new Two Rooms project through the New Project window, the whole map in view. */
async function twoRooms(page: Page, name: string): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, 'two-rooms');
  await page.keyboard.press('0');
}

/** Put a thing from a library tab on a cell, then back to the select tool. */
async function place(page: Page, tab: string, type: string, x: number, y: number): Promise<void> {
  await openTab(page, tab);
  await page.getByTestId(`thing-${type}`).click();
  await clickCell(page, x, y);
  await page.keyboard.press('v');
}

const dlg = (page: Page) => page.getByTestId('story-event-dialog');

/** Story tab → New event, named, with its "When…". */
async function newEvent(page: Page, name: string, trigger: string): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('story-events-new').click();
  await expect(dlg(page)).toBeVisible();
  await type(page, 'event-name', name);
  await dlg(page).getByTestId('event-trigger').selectOption(trigger);
}

/** "Show a message": typed in the box under "Add what happens" (no Add press). */
async function say(page: Page, text: string): Promise<void> {
  await dlg(page).getByTestId('event-add-kind').selectOption('message');
  const box = dlg(page).getByTestId('event-draft-text');
  await box.fill(text);
  await box.press('Enter');
  await expect(dlg(page).getByTestId('event-summary')).toContainText(`show "${text}" (saved)`);
}

async function seconds(page: Page, s: number): Promise<void> {
  await type(page, 'event-seconds', String(s));
  await expect(dlg(page).getByTestId('event-summary')).toContainText(`${s} second${s === 1 ? '' : 's'} after the map starts`);
}

async function done(page: Page): Promise<void> {
  await dlg(page).getByTestId('story-event-done').click();
  await expect(dlg(page)).toBeHidden();
}

/** Playtest from this map (the toolbar's Play), the clock held: sfm.play.simulate moves it on. */
async function playtest(page: Page, button = 'play-button'): Promise<void> {
  await page.getByTestId(button).click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000, intervals: [50] }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

const run = (page: Page, s: number) => page.evaluate((s) => void window.sfm.play.simulate({}, s), s);
const at = (page: Page, x: number, y: number, angle: number) =>
  page.evaluate(([x, y, angle]) => void (window.sfm.play.teleport(x, y), window.sfm.play.face(angle)), [x, y, angle] as const);
const use = async (page: Page) => {
  await page.evaluate(() => void window.sfm.play.use());
  await run(page, 0.1);
};
const message = (page: Page) => page.getByTestId('play-message');
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

/** Shoot the living enemy nearest to (x, y) until it is down, from two cells west of it (kept alive meanwhile). */
async function kill(page: Page, x: number, y: number): Promise<void> {
  const down = await page.evaluate(
    ([x, y]) => {
      const sfm = window.sfm;
      sfm.play.give('shotgun');
      const near = () =>
        sfm.play
          .state()!
          .enemies.filter((e) => e.health > 0 && e.counts)
          .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
      const first = near();
      if (!first) return false;
      for (let i = 0; i < 60; i++) {
        const e = sfm.play.state()!.enemies.find((q) => q.id === first.id)!;
        if (e.health <= 0) return true;
        sfm.play.setCondition(100, 100);
        sfm.play.teleport(e.x - 2, e.y);
        sfm.play.face(0);
        sfm.play.fire(0.05);
        sfm.play.simulate({}, 0.3);
      }
      return false;
    },
    [x, y] as const,
  );
  expect(down).toBe(true);
  await run(page, 0.2);
}

test('every "When…": its event shows its message in Playtest', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await twoRooms(page, 'Every trigger');
  // What the events watch.
  await place(page, 'enemies', 'enemy_zombie', 38, 15);
  await place(page, 'enemies', 'enemy_zombie', 38, 27);
  await place(page, 'objects', 'switch', 7, 18);
  await place(page, 'objects', 'key_red', 12, 24);
  await place(page, 'objects', 'exit', 40, 21);
  await place(page, 'story', 'artifact', 13, 17);
  await openTab(page, 'story');
  await page.getByTestId('thing-document').click();
  await clickCell(page, 10, 17);
  await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
  await type(page, 'doc-title-input', 'Shift log');
  await type(page, 'doc-page-text-0', 'Nobody came back from room 2.');
  await page.getByTestId('story-doc-done').click();
  await page.keyboard.press('v');

  await newEvent(page, 'Start', 'start');
  await say(page, 'Hello, start.');
  await done(page);
  await newEvent(page, 'Two seconds', 'time');
  await seconds(page, 2);
  await say(page, 'Two seconds in.');
  await done(page);
  // A flag turned on after 4 seconds sets off the flag event.
  await newEvent(page, 'Bell on', 'time');
  await seconds(page, 4);
  await dlg(page).getByTestId('event-add-kind').selectOption('flag');
  await type(page, 'event-draft-flag', 'bell');
  await expect(dlg(page).getByTestId('event-summary')).toContainText('turn the flag "bell" on (saved)');
  await done(page);
  await newEvent(page, 'Bell', 'flag');
  await type(page, 'event-flag', 'bell');
  await say(page, 'The bell flag.');
  await done(page);
  await newEvent(page, 'Corridor', 'enter');
  await dlg(page).getByTestId('event-pick-area').click();
  await dragCells(page, [19, 21], [21, 21]);
  await expect(dlg(page).getByTestId('event-area')).toContainText('Area 3 × 1');
  await say(page, 'Into the corridor.');
  await done(page);
  await newEvent(page, 'Switch', 'use');
  await dlg(page).getByTestId('event-pick-thing').click();
  await clickCell(page, 7, 18);
  await expect(dlg(page).getByTestId('event-thing')).toContainText('Switch');
  await say(page, 'Switch used.');
  await done(page);
  await newEvent(page, 'Door', 'door');
  await dlg(page).getByTestId('event-pick-door').click();
  await clickCell(page, 28, 21);
  await expect(dlg(page).getByTestId('event-door')).toContainText('Door at 28, 21');
  await say(page, 'The door opens.');
  await done(page);
  await newEvent(page, 'First zombie', 'kill');
  await dlg(page).getByTestId('event-pick-thing').click();
  await clickCell(page, 38, 15);
  await expect(dlg(page).getByTestId('event-summary')).toContainText('When the Zombie at 38, 15 is defeated');
  await say(page, 'One down.');
  await done(page);
  await newEvent(page, 'All', 'all_killed');
  await say(page, 'All clear.');
  await done(page);
  await newEvent(page, 'Key', 'pickup');
  await dlg(page).getByTestId('event-pick-thing').click();
  await clickCell(page, 12, 24);
  await say(page, 'Got the key event.');
  await done(page);
  await newEvent(page, 'Read', 'read');
  await dlg(page).getByTestId('event-pick-thing').click();
  await clickCell(page, 10, 17);
  await say(page, 'Read event.');
  await done(page);
  await newEvent(page, 'Artifact', 'artifact');
  await dlg(page).getByTestId('event-pick-thing').click();
  await clickCell(page, 13, 17);
  await say(page, 'Artifact event.');
  await done(page);
  await newEvent(page, 'Exit', 'finish');
  await say(page, 'The exit event.');
  await done(page);
  // The Story tab says each event in words.
  await expect(page.getByTestId('story-events')).toContainText('When the player reaches the exit → show "The exit event."');
  await expect(page.getByTestId('story-events')).not.toContainText('Does nothing yet');

  await playtest(page);
  await expect(message(page)).toHaveText('Hello, start.');
  await run(page, 2.2);
  await expect(message(page)).toHaveText('Two seconds in.');
  await run(page, 2.2);
  await expect(message(page)).toHaveText('The bell flag.');
  await at(page, 20.5, 21.5, 0);
  await run(page, 0.2);
  await expect(message(page)).toHaveText('Into the corridor.');
  await at(page, 7.7, 18.5, 180);
  await use(page);
  await expect(message(page)).toHaveText('Switch used.');
  await at(page, 10.5, 18.3, 270);
  await use(page);
  await expect(page.getByTestId('doc-title')).toHaveText('Shift log');
  await page.getByTestId('doc-close').click();
  await run(page, 0.1);
  await expect(message(page)).toHaveText('Read event.');
  await at(page, 13.5, 18.3, 270);
  await use(page);
  await page.getByTestId('artifact-take').click();
  await run(page, 0.1);
  await expect(message(page)).toHaveText('Artifact event.');
  await at(page, 12.5, 24.5, 90);
  await run(page, 0.2);
  await expect(message(page)).toHaveText('Got the key event.');
  await at(page, 27.5, 21.5, 0);
  await use(page);
  await run(page, 0.5);
  await expect(message(page)).toHaveText('The door opens.');
  await kill(page, 38.5, 15.5);
  await expect(message(page)).toHaveText('One down.');
  await kill(page, 38.5, 27.5);
  await expect(message(page)).toHaveText('All clear.');
  await at(page, 39.2, 21.5, 0);
  await page.evaluate(() => void window.sfm.play.simulate({ forward: 1 }, 0.6));
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('play-done-words')).toHaveText('The exit event.');
  expect(errors).toEqual([]);
});

test('the words the player reads are typed in the event window: a dialogue, a document, a story sequence, a cutscene caption', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await twoRooms(page, 'Every word');
  // "Start a dialogue": who speaks and what they say, right there.
  await newEvent(page, 'Talk', 'start');
  await dlg(page).getByTestId('event-add-kind').selectOption('dialogue');
  await dlg(page).getByTestId('event-draft-speaker').fill('Radio');
  await type(page, 'event-draft-say', 'Can you hear me?\nGet to the door.');
  await expect(dlg(page).getByTestId('event-action-0-lines')).toContainText('Radio: Can you hear me?');
  await expect(dlg(page).getByTestId('event-action-0-lines')).toContainText('Radio: Get to the door.');
  await expect(dlg(page).getByTestId('event-summary')).toHaveText('When the map starts → start the dialogue "Radio" ("Can you hear me?") (saved)');
  // "Edit lines" opens the dialogue; its Done comes back to the event.
  await dlg(page).getByTestId('event-action-0-edit').click();
  await expect(page.getByTestId('story-dialogue-done')).toBeVisible();
  await page.getByTestId('story-dialogue-done').click();
  await expect(dlg(page)).toBeVisible();
  await expect(dlg(page).getByTestId('event-name')).toHaveValue('Talk');
  await done(page);
  // "Show a document": its title and text.
  await newEvent(page, 'Orders', 'time');
  await seconds(page, 1);
  await dlg(page).getByTestId('event-add-kind').selectOption('document');
  await dlg(page).getByTestId('event-draft-title').fill('Orders');
  await type(page, 'event-draft-words', 'Find the red key.');
  await expect(dlg(page).getByTestId('event-action-0-words')).toHaveValue('Find the red key.');
  await expect(dlg(page).getByTestId('event-action-0-title')).toHaveValue('Orders');
  // Changed right there: kept.
  await type(page, 'event-action-0-words', 'Find the red key. Then run.');
  await done(page);
  // "Play a story sequence": its card.
  await newEvent(page, 'Chapter', 'time');
  await seconds(page, 2);
  await dlg(page).getByTestId('event-add-kind').selectOption('sequence');
  await dlg(page).getByTestId('event-draft-title').fill('Chapter 1');
  await type(page, 'event-draft-words', 'The night shift begins.');
  await expect(dlg(page).getByTestId('event-action-0-title')).toHaveValue('Chapter 1');
  await done(page);
  // "Play a cutscene": a caption makes one.
  await newEvent(page, 'Upstairs', 'time');
  await seconds(page, 3);
  await dlg(page).getByTestId('event-add-kind').selectOption('cutscene');
  await dlg(page).getByTestId('event-draft-caption').fill('Meanwhile, upstairs…');
  await dlg(page).getByTestId('event-draft-caption').press('Enter');
  await expect(dlg(page).getByTestId('event-action-0-steps')).toContainText('caption "Meanwhile, upstairs…"');
  // "Edit the steps" opens it. A wait picked in its add row is added at once (the Add press that may follow adds nothing
  // more), and a step's kind changes on its card. Done comes back to the event.
  await dlg(page).getByTestId('event-action-0-edit').click();
  await expect(page.getByTestId('story-cutscene-done')).toBeVisible();
  await page.getByTestId('cutscene-add-kind').selectOption('wait');
  await expect(page.getByTestId('cutscene-step-1')).toBeVisible();
  await expect(page.getByTestId('cutscene-draft-note')).toContainText('is added to the list above');
  await page.getByTestId('cutscene-add-step').click();
  await expect(page.getByTestId('cutscene-step-2')).toHaveCount(0);
  await page.getByTestId('cutscene-step-1-kind').selectOption('fade');
  await expect(page.getByTestId('cutscene-step-1').getByRole('radio', { name: 'Back from black' })).toBeVisible();
  await page.getByTestId('story-cutscene-done').click();
  await expect(dlg(page)).toBeVisible();
  await expect(dlg(page).getByTestId('event-action-0-steps')).toContainText('fade to black');
  await done(page);
  // An event with nothing to do is flagged in the list and by the map check.
  await newEvent(page, 'Forgotten', 'start');
  await expect(dlg(page).getByTestId('event-summary')).toHaveText('When the map starts → does nothing yet: choose what happens below and fill it in.');
  await done(page);
  await expect(page.getByTestId('story-events')).toContainText('Does nothing yet: add what happens');
  expect(await page.evaluate(() => window.sfm.problems().map((p) => p.id.split(':')[0]))).toContain('event-empty');

  await playtest(page);
  await expect(page.getByTestId('dialogue-text')).toHaveText('Can you hear me?');
  await expect(page.getByTestId('dialogue-speaker')).toHaveText('Radio');
  await page.getByTestId('dialogue-next').click();
  await expect(page.getByTestId('dialogue-text')).toHaveText('Get to the door.');
  await page.getByTestId('dialogue-next').click();
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  await run(page, 1.2);
  await expect(page.getByTestId('doc-title')).toHaveText('Orders');
  await expect(page.getByTestId('doc-reader')).toContainText('Find the red key. Then run.');
  await page.getByTestId('doc-close').click();
  await run(page, 1.2);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Chapter 1');
  await expect(page.getByTestId('story-sequence')).toContainText('The night shift begins.');
  await page.getByTestId('story-next').click();
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await run(page, 1.2);
  await expect(page.getByTestId('cutscene-caption')).toHaveText('Meanwhile, upstairs…');
  expect(errors).toEqual([]);
});

test('every thing an event does to the map: doors, show and hide, darkness, sound, music, give, flags', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await twoRooms(page, 'Every action');
  // A shotgun hidden until an event shows it; a red key an event hides.
  await openTab(page, 'weapons');
  await page.getByTestId('thing-weapon_shotgun').click();
  await clickCell(page, 12, 19);
  await page.getByTestId('properties').getByText('In the map from the start').click();
  await expect(page.getByTestId('prop-hidden')).toBeChecked();
  await page.keyboard.press('v');
  await place(page, 'objects', 'key_red', 12, 23);

  // Half a second in (so the clock is held by then: a message shows for a few seconds of real time).
  await newEvent(page, 'World', 'time');
  await seconds(page, 0.5);
  await dlg(page).getByTestId('event-add-kind').selectOption('door');
  await dlg(page).getByTestId('event-draft-door').click();
  await clickCell(page, 28, 21);
  await expect(dlg(page).getByTestId('event-summary')).toContainText('open the door at 28, 21');
  await dlg(page).getByTestId('event-add-kind').selectOption('show');
  await dlg(page).getByTestId('event-draft-thing').click();
  await clickCell(page, 12, 19);
  await dlg(page).getByTestId('event-add-kind').selectOption('hide');
  await dlg(page).getByTestId('event-draft-thing').click();
  await clickCell(page, 12, 23);
  await dlg(page).getByTestId('event-add-kind').selectOption('sound');
  await dlg(page).getByTestId('event-add-kind').selectOption('give');
  await dlg(page).getByTestId('event-action-4-give').selectOption('weapon_rifle');
  await dlg(page).getByTestId('event-add-kind').selectOption('flag');
  await type(page, 'event-draft-flag', 'lit');
  await expect(dlg(page).getByTestId('event-summary')).toHaveText(
    '0.5 seconds after the map starts → open the door at 28, 21, then show the Shotgun at 12, 19, then hide the Red key at 12, 23, then play the sound "Changing weapon",' +
      ' then give the player assault rifle, then turn the flag "lit" on (saved)',
  );
  await done(page);
  await newEvent(page, 'Lit', 'flag');
  await type(page, 'event-flag', 'lit');
  await say(page, 'Lit.');
  await done(page);
  await newEvent(page, 'Dark', 'time');
  await seconds(page, 2);
  await dlg(page).getByTestId('event-add-kind').selectOption('light');
  await dlg(page).getByTestId('event-action-0-light').fill('85');
  await expect(dlg(page).getByTestId('event-summary')).toContainText('make it 85% dark (saved)');
  await done(page);
  await newEvent(page, 'Music', 'time');
  await seconds(page, 3);
  await dlg(page).getByTestId('event-add-kind').selectOption('music');
  await dlg(page).getByTestId('event-action-0-music').selectOption({ label: 'Ward 13' });
  await expect(dlg(page).getByTestId('event-summary')).toContainText('play the music "Ward 13" (saved)');
  await done(page);
  await newEvent(page, 'Shut', 'time');
  await seconds(page, 4);
  await dlg(page).getByTestId('event-add-kind').selectOption('door');
  await dlg(page).getByTestId('event-draft-door').click();
  await clickCell(page, 28, 21);
  await dlg(page).getByTestId('event-action-0').getByRole('radio', { name: 'Close' }).click();
  await expect(dlg(page).getByTestId('event-summary')).toContainText('close the door at 28, 21 (saved)');
  await done(page);

  await playtest(page);
  await run(page, 0.6);
  // The rifle given in the same moment: its notice goes under the event's words, not over them.
  await expect(message(page)).toHaveText(/^Lit\.\s+You got the assault rifle!/);
  const door = async () => (await state(page)).doors.find((d) => d.x === 28 && d.y === 21)!.open;
  await run(page, 1);
  expect(await door()).toBeGreaterThan(0.9);
  const s = await state(page);
  expect(s.pickups.filter((p) => !p.taken).map((p) => p.type)).toContain('weapon_shotgun');
  expect(s.pickups.filter((p) => !p.taken).map((p) => p.type)).not.toContain('key_red');
  expect(s.audio.recent).toContain('switch');
  expect(s.owned).toContain('rifle');
  expect(s.story.flags).toContain('lit');
  // Darkness: the picture gets darker.
  await at(page, 12.5, 21.5, 0);
  await run(page, 0.1);
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.sample()))?.brightness ?? 0).toBeGreaterThan(0);
  const before = (await page.evaluate(() => window.sfm.play.sample()))!.brightness;
  await run(page, 1.2);
  expect((await state(page)).story.darkness).toBe(85);
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.sample()))!.brightness).toBeLessThan(before * 0.6);
  await run(page, 1);
  await expect.poll(async () => (await state(page)).audio.music).not.toBe('none');
  await run(page, 1);
  await run(page, 1.5);
  expect(await door()).toBeLessThan(0.1);
  expect(errors).toEqual([]);
});

test('"Go to" the next map and "End the map", and an objective an event completes', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await twoRooms(page, 'Every ending');
  await openTab(page, 'maps');
  await page.getByTestId('add-map').click();
  await page.getByTestId('template-starter-room').click();
  await page.getByTestId('new-map-dialog').locator('input.text-input').first().fill('Second');
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('new-map-dialog')).toHaveCount(0);
  // The second map: a message as it starts (an objective's goal), then the map ends.
  await newEvent(page, 'Arrive', 'start');
  await say(page, 'Arrived.');
  await expect(dlg(page).getByTestId('event-where')).toContainText('On map: Second');
  await done(page);
  await newEvent(page, 'Over', 'time');
  await seconds(page, 3);
  await dlg(page).getByTestId('event-add-kind').selectOption('end');
  await expect(dlg(page).getByTestId('event-summary')).toHaveText('3 seconds after the map starts → finish the map (saved)');
  await done(page);
  await page.keyboard.press('Escape');
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('HUD').click();
  await page.getByTestId('gs-objective-add').click();
  await type(page, 'gs-objective-text-0', 'Arrive');
  await page.getByTestId('gs-objective-goal-0').selectOption('event');
  await page.getByTestId('gs-objective-event-0').selectOption({ label: 'Arrive' });
  await page.keyboard.press('Escape');
  // The first map: after a second, go to the second.
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: 'Map 1' }).click();
  await newEvent(page, 'Onward', 'time');
  await seconds(page, 1);
  await expect(dlg(page).getByTestId('event-where')).toContainText('On map: Map 1');
  await dlg(page).getByTestId('event-add-kind').selectOption('goto');
  await dlg(page).getByTestId('event-draft-goto').selectOption({ label: 'Go to map: Second' });
  await expect(dlg(page).getByTestId('event-summary')).toHaveText('1 second after the map starts → go to the map "Second" (saved)');
  // The story in between, typed right there too.
  await dlg(page).getByTestId('event-action-0-transition-title').fill('Below');
  await type(page, 'event-action-0-transition-words', 'Down the stairs.');
  await expect(dlg(page).getByTestId('event-action-0-transition')).toHaveValue(/.+/);
  await done(page);

  await playtest(page);
  await expect(page.locator('.play-map')).toHaveText('Map 1');
  await run(page, 1.3);
  // The map ends as at an exit: the score screen's button leads on to where the event goes.
  await expect(page.getByTestId('play-next')).toHaveText('Next map: Second', { timeout: 10_000 });
  await page.getByTestId('play-next').click();
  await expect(page.getByTestId('story-slide-title')).toHaveText('Below');
  await expect(page.getByTestId('story-sequence')).toContainText('Down the stairs.');
  await page.getByTestId('story-next').click();
  await expect(page.locator('.play-map')).toHaveText('Second', { timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  await expect(message(page)).toHaveText('Arrived.');
  await expect(page.getByTestId('play-objective-done')).toContainText('Arrive');
  await run(page, 3.3);
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

let exported = '';

test('a smaller set in an exported game, opened offline: a message, a typed dialogue, a document, a flag, the darkness, the end', async ({ browser }) => {
  test.setTimeout(420_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  // Exporting reads the app's script again; Chrome's disk cache can fail to keep it (net::ERR_CACHE_WRITE_FAILURE).
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await twoRooms(page, 'Every export');
  await newEvent(page, 'Hello', 'start');
  await dlg(page).getByTestId('event-add-kind').selectOption('dialogue');
  await type(page, 'event-draft-say', 'Exported hello.');
  await done(page);
  await newEvent(page, 'Note', 'time');
  await seconds(page, 1);
  await dlg(page).getByTestId('event-add-kind').selectOption('document');
  await type(page, 'event-draft-words', 'Written in the event window.');
  await done(page);
  await newEvent(page, 'Flag', 'time');
  await seconds(page, 2);
  await dlg(page).getByTestId('event-add-kind').selectOption('flag');
  await type(page, 'event-draft-flag', 'late');
  await dlg(page).getByTestId('event-add-kind').selectOption('light');
  await dlg(page).getByTestId('event-action-1-light').fill('70');
  await done(page);
  await newEvent(page, 'Late', 'flag');
  await type(page, 'event-flag', 'late');
  await say(page, 'Late now.');
  await dlg(page).getByTestId('event-add-kind').selectOption('end');
  await done(page);
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const out = resolve(test.info().project.outputDir, 'story-every-option');
  mkdirSync(out, { recursive: true });
  exported = resolve(out, `every-export-${Date.now()}.html`);
  await download.saveAs(exported);
  await ctx.close();
  expect(errors).toEqual([]);

  const off = await browser.newContext();
  await off.setOffline(true);
  const game = await off.newPage();
  const gameErrors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(exported).href);
  const title = game.getByTestId('title-new');
  await expect(title.or(game.getByTestId('dialogue-text'))).toBeVisible({ timeout: 60_000 });
  if (await title.isVisible()) await title.click();
  await expect(game.getByTestId('dialogue-text')).toHaveText('Exported hello.', { timeout: 30_000 });
  await game.evaluate(() => window.sfm.play.holdTime(true));
  await game.getByTestId('dialogue-next').click();
  await expect(game.getByTestId('dialogue')).toHaveCount(0);
  await run(game, 1.2);
  await expect(game.getByTestId('doc-reader')).toContainText('Written in the event window.');
  await game.getByTestId('doc-close').click();
  await run(game, 1);
  expect((await state(game)).story.darkness).toBe(70);
  await expect(game.getByTestId('play-done')).toBeVisible({ timeout: 10_000 });
  expect(gameErrors).toEqual([]);
  await off.close();
});
