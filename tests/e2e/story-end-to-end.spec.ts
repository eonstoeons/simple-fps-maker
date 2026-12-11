/**
 * The whole story chain, built in the editor the way an owner would and played twice: with the editor's Play
 * button, and as an exported web game opened from the file offline with the editor closed.
 *
 * Campaign "Story Run": episode "The Signal" (Reception, Lab), then "Below" (Docks, Roof). Each episode has an
 * intro and an ending. Reception: an intro cutscene (camera, caption, fade), a note to read, walking into the lobby
 * shows a message, plays a sound, completes "Reach the lobby" (so "Take the shotgun" is next) and reveals a hidden
 * shotgun; taking it completes that objective. Lab: Dr. Iris with three answers (a medkit, "take me to the docks"
 * which goes to episode 2, goodbye). Docks: an event on the same cells as the lobby's, with its own message: only
 * that map's event runs there. Every exit leads on: Reception → Lab → (episode 1 ending, card, intro) → Docks →
 * Roof → episode 2 ending → the end.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, dragCells, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/story-end-to-end';
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });

/** Type into a box and leave it (story windows save on leaving). */
async function type(page: Page, testId: string, text: string): Promise<void> {
  await page.getByTestId(testId).fill(text);
  await page.getByTestId(testId).blur();
}

/** Show the starter room (inside x 18…29, y 19…27) on the map canvas. */
const look = (page: Page) => page.evaluate(() => window.sfm.setView({ zoom: 22, x: -300, y: -330 }));

/** A new map from the Starter Room template (player start at 19, 23 facing east), with a Level Exit at (28, 23). */
async function addMap(page: Page, name: string): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId('add-map').click();
  await page.getByTestId('template-starter-room').click();
  await page.getByTestId('new-map-dialog').locator('input.text-input').first().fill(name);
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('new-map-dialog')).toHaveCount(0);
  await look(page);
  await page.keyboard.press('x');
  await clickCell(page, 28, 23);
}

async function openMap(page: Page, name: string): Promise<void> {
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: name }).click();
  await look(page);
}

async function newSequence(page: Page, name: string, text: string): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('story-seqs-new').click();
  await expect(page.getByTestId('story-seq-dialog')).toBeVisible();
  await type(page, 'seq-name', name);
  await type(page, 'slide-title-0', name);
  await type(page, 'slide-text-0', text);
  await page.getByTestId('story-seq-done').click();
}

/** The whole project, through the editor. */
async function build(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => window.sfm.newProject('Story Run', 'starter-room'));
  await expect(page.getByTestId('editor')).toBeVisible();
  // Map 1 is called Reception (double-click its name).
  await openTab(page, 'maps');
  await page.getByTestId('map-row').first().dblclick();
  await page.getByTestId('prompt-dialog').locator('input').fill('Reception');
  await page.getByTestId('prompt-ok').click();
  await look(page);
  await page.keyboard.press('x');
  await clickCell(page, 28, 23);
  for (const name of ['Lab', 'Docks', 'Roof']) await addMap(page, name);

  for (const [name, text] of [
    ['Signal intro', 'A signal from under the station.'],
    ['Signal ending', 'The lift goes down.'],
    ['Below intro', 'The docks are flooded.'],
    ['Below ending', 'Daylight, at last.'],
  ])
    await newSequence(page, name, text);

  // ---- Reception
  await openMap(page, 'Reception');
  // A shotgun, hidden until the lobby event shows it.
  await openTab(page, 'weapons');
  await page.getByTestId('thing-weapon_shotgun').click();
  await clickCell(page, 25, 20);
  await page.getByTestId('properties').getByText('In the map from the start').click();
  await expect(page.getByTestId('prop-hidden')).toBeChecked();
  // A note on the floor.
  await openTab(page, 'story');
  await page.getByTestId('thing-document').click();
  await clickCell(page, 21, 26);
  await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
  await type(page, 'doc-title-input', 'Night log');
  await type(page, 'doc-page-text-0', 'The lift died at 02:40. Something answered the radio.');
  await page.getByTestId('story-doc-done').click();
  // Walking into the lobby (the column of cells at x 23).
  await page.getByTestId('story-events-new').click();
  await type(page, 'event-name', 'Lobby');
  await page.getByTestId('event-trigger').selectOption('enter');
  await page.getByTestId('event-pick-area').click();
  await dragCells(page, [23, 19], [23, 27]);
  await expect(page.getByTestId('event-area')).toContainText('Area 1 × 9');
  await page.getByTestId('event-add-kind').selectOption('message');
  await page.getByTestId('event-add-action').click();
  await type(page, 'event-action-0-text', 'The lights flicker.');
  await page.getByTestId('event-add-kind').selectOption('sound');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-add-kind').selectOption('show');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-2-thing').click();
  await clickCell(page, 25, 20);
  await expect(page.getByTestId('event-action-2')).toContainText('Shotgun');
  await page.getByTestId('story-event-done').click();
  // The intro cutscene: the camera by the desk looking west, a caption, a fade to black and back.
  await page.getByTestId('story-cutscenes-new').click();
  await type(page, 'cutscene-name', 'Arrival');
  await page.getByTestId('cutscene-add-kind').selectOption('camera');
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('cutscene-step-0-place').click();
  await clickCell(page, 27, 21);
  await page.getByTestId('cutscene-step-0').locator('label.mini-field', { hasText: 'Looks' }).locator('select').selectOption('180');
  await page.getByTestId('cutscene-add-kind').selectOption('text');
  await page.getByTestId('cutscene-add-step').click();
  await type(page, 'cutscene-step-1-text', 'Reception. 03:00.');
  // Fade to black, hold it a second, fade back.
  await page.getByTestId('cutscene-add-kind').selectOption('fade');
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('cutscene-add-kind').selectOption('wait');
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('cutscene-add-kind').selectOption('fade');
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('cutscene-step-4').getByRole('radio', { name: 'Back from black' }).click();
  await page.getByTestId('story-cutscene-done').click();
  await page.getByTestId('story-events-new').click();
  await type(page, 'event-name', 'Intro');
  await page.getByTestId('event-trigger').selectOption('start');
  await page.getByTestId('event-add-kind').selectOption('cutscene');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-cut').selectOption({ label: 'Arrival' });
  await page.getByTestId('story-event-done').click();
  // Objectives: reach the lobby (the event), then take the shotgun.
  const shotgun = await page.evaluate(() => window.sfm.things().find((t) => t.type === 'weapon_shotgun')!.id);
  const lobby = await page.evaluate(() => window.sfm.getLevel()!.story.events.find((e) => e.name === 'Lobby')!.id);
  // Nothing selected: the Properties panel shows the map, with Game settings.
  await page.keyboard.press('v');
  await page.keyboard.press('Escape');
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('HUD').click();
  await page.getByTestId('gs-objective-add').click();
  await type(page, 'gs-objective-text-0', 'Reach the lobby');
  await page.getByTestId('gs-objective-goal-0').selectOption('event');
  await page.getByTestId('gs-objective-event-0').selectOption(lobby);
  await page.getByTestId('gs-objective-add').click();
  await type(page, 'gs-objective-text-1', 'Take the shotgun');
  await page.getByTestId('gs-objective-goal-1').selectOption('take');
  await page.getByTestId('gs-objective-thing-1').selectOption(shotgun);
  await page.keyboard.press('Escape');

  // ---- Lab: Dr. Iris, three answers.
  await openMap(page, 'Lab');
  await openTab(page, 'story');
  await page.getByTestId('thing-npc').click();
  await clickCell(page, 24, 23);
  await type(page, 'prop-npc-name', 'Dr. Iris');
  await type(page, 'talk-line-0', 'The lift goes down to the docks.');
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-0-text', 'Give me a medkit.');
  await type(page, 'talk-answer-0-reply', 'Here. Stay alive.');
  await page.getByTestId('talk-answer-0-does').selectOption('give');
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-1-text', 'Take me to the docks.');
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-2-text', 'Goodbye.');

  // ---- Docks: an event on the very cells of the lobby's, with its own words.
  await openMap(page, 'Docks');
  await openTab(page, 'story');
  await page.getByTestId('story-events-new').click();
  await type(page, 'event-name', 'Quay');
  await page.getByTestId('event-pick-area').click();
  await dragCells(page, [23, 19], [23, 27]);
  await page.getByTestId('event-add-kind').selectOption('message');
  await page.getByTestId('event-add-action').click();
  await type(page, 'event-action-0-text', 'Water everywhere.');
  await page.getByTestId('story-event-done').click();

  // ---- Episodes and the campaign.
  await openTab(page, 'campaigns');
  await page.getByTestId('episode-new').click();
  await type(page, 'episode-name', 'The Signal');
  for (const other of ['Docks', 'Roof']) {
    const out = page.getByTestId('episode-dialog').getByRole('button', { name: `Take out ${other}` });
    if (await out.count()) await out.click();
  }
  for (const map of ['Reception', 'Lab']) {
    const maps = page.getByTestId('episode-maps');
    if (!(await maps.locator('li').filter({ hasText: map }).count())) {
      await page.getByTestId('episode-maps-add-choice').selectOption({ label: map });
      await page.getByTestId('episode-maps-add').click();
    }
  }
  await expect(page.getByTestId('episode-maps').locator('.ordered-name')).toHaveText(['Reception', 'Lab']);
  await page.getByTestId('episode-intro').selectOption({ label: 'Signal intro' });
  await page.getByTestId('episode-ending').selectOption({ label: 'Signal ending' });
  await page.getByTestId('episode-done').click();
  await page.getByTestId('episode-new').click();
  await type(page, 'episode-name', 'Below');
  for (const map of ['Docks', 'Roof']) {
    const maps = page.getByTestId('episode-maps');
    if (!(await maps.locator('li').filter({ hasText: map }).count())) {
      await page.getByTestId('episode-maps-add-choice').selectOption({ label: map });
      await page.getByTestId('episode-maps-add').click();
    }
  }
  await expect(page.getByTestId('episode-maps').locator('.ordered-name')).toHaveText(['Docks', 'Roof']);
  await page.getByTestId('episode-intro').selectOption({ label: 'Below intro' });
  await page.getByTestId('episode-ending').selectOption({ label: 'Below ending' });
  await page.getByTestId('episode-done').click();
  await page.getByTestId('campaign-new').click();
  await type(page, 'campaign-name', 'Story Run');
  await page.getByTestId('campaign-done').click();

  // Dr. Iris's second answer goes to episode 2 (it exists now).
  await openMap(page, 'Lab');
  await page.keyboard.press('v');
  await clickCell(page, 24, 23);
  await page.getByTestId('talk-answer-1-does').selectOption('goto');
  await page.getByTestId('talk-answer-1-goto').selectOption({ label: 'Go to episode: Below' });
  await openMap(page, 'Reception');
}

/** What the game shows now, as a word and a title ("story: Below intro"). */
async function screenNow(page: Page): Promise<string> {
  const sc = await page.evaluate(() => window.sfm.shell.screen());
  const text = async (id: string) =>
    (
      (await page
        .getByTestId(id)
        .first()
        .textContent({ timeout: 500 })
        .catch(() => '')) ?? ''
    ).trim();
  if (sc === 'sequence') return `story: ${await text('story-slide-title')}`;
  if (sc === 'card') return `card: ${await text('episode-card-title')}`;
  if (sc === 'episode-done') return `episode complete, next: ${await page.getByTestId('episode-done-next').locator('strong').textContent()}`;
  return String(sc);
}

/** Click on through story slides, "episode complete" and title cards, as a player does, until a map (or the end) shows. */
async function onward(page: Page): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < 20; i++) {
    const now = await screenNow(page);
    if (now === 'play' || now === 'the-end') break;
    seen.push(now);
    if (now.startsWith('story: ')) await page.getByTestId('story-next').click();
    else if (now.startsWith('card: ')) await page.getByTestId('episode-card-go').click();
    else if (now.startsWith('episode complete')) await page.getByTestId('episode-done-go').click();
    else await expect.poll(() => screenNow(page), { timeout: 15_000 }).not.toBe(now);
    await expect.poll(() => screenNow(page)).not.toBe(now);
  }
  return seen;
}

const toPlay = async (page: Page) => {
  const seen = await onward(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  return seen;
};

const at = (page: Page, x: number, y: number, angle: number) =>
  page.evaluate(([x, y, angle]) => (window.sfm.play.teleport(x, y), window.sfm.play.face(angle)), [x, y, angle] as const);

/** Walk east into the exit; the score screen offers the next map. */
async function exitTo(page: Page, next: string | null): Promise<void> {
  await at(page, 26.8, 23.5, 0);
  await page.keyboard.down('KeyW');
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.up('KeyW');
  if (next) {
    await expect(page.getByTestId('play-next')).toHaveText(`Next map: ${next}`);
    await page.getByTestId('play-next').click();
  } else {
    await expect(page.getByTestId('play-next')).toHaveCount(0);
    await page.getByTestId('play-from-start').click();
  }
}

const message = (page: Page) => page.getByTestId('play-message');

/** Reception: the cutscene, the note, the lobby, the shotgun, the exit. */
async function reception(page: Page, prefix: string): Promise<void> {
  // The intro cutscene: the camera by the desk, the caption, then black.
  await expect(page.getByTestId('cutscene-caption')).toHaveText('Reception. 03:00.', { timeout: 15_000 });
  await shot(page, `${prefix}-cutscene-caption`);
  await expect
    .poll(() => page.locator('.cutscene-fade').evaluate((el) => Number(getComputedStyle(el).opacity)), { timeout: 15_000, intervals: [50] })
    .toBeGreaterThan(0.9);
  await shot(page, `${prefix}-cutscene-black`);
  await expect(page.getByTestId('cutscene')).toHaveCount(0, { timeout: 15_000 });
  // The first objective.
  await expect(page.getByTestId('play-objectives')).toContainText('Reach the lobby');
  // The note: Read, E.
  await at(page, 21.5, 25.2, 90);
  await expect(page.getByTestId('play-prompt')).toContainText('Read: Night log');
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('doc-title')).toHaveText('Night log');
  await expect(page.getByTestId('doc-reader')).toContainText('Something answered the radio.');
  await shot(page, `${prefix}-note`);
  await page.getByTestId('doc-close').click();
  // No shotgun yet.
  await expect(page.getByRole('button', { name: 'Slot 3 (nothing yet)' })).toBeDisabled();
  // Into the lobby: the message, the sound, the next objective, the shotgun appears.
  const played = await page.evaluate(() => window.sfm.play.state()!.audio.played);
  await at(page, 21.5, 23.5, 0);
  await page.keyboard.down('KeyW');
  await expect(message(page)).toContainText('The lights flicker.', { timeout: 8000 });
  await page.keyboard.up('KeyW');
  await expect(page.getByTestId('play-objective-done')).toContainText('Reach the lobby');
  await expect(page.getByTestId('play-objectives')).toContainText('Take the shotgun');
  // The event's sound: a new 'Play a sound' starts on the secret chime (STY-66; it was the weapon-change sound before).
  expect(await page.evaluate(() => window.sfm.play.state()!.audio.recent)).toContain('secret');
  expect(await page.evaluate(() => window.sfm.play.state()!.audio.played)).toBeGreaterThan(played);
  await at(page, 23.6, 20.5, 0);
  await shot(page, `${prefix}-shotgun-shown`);
  await page.keyboard.down('KeyW');
  await expect(page.getByRole('button', { name: 'Shotgun' })).toBeEnabled({ timeout: 8000 });
  await page.keyboard.up('KeyW');
  await expect(page.getByTestId('play-objective-done')).toContainText('Take the shotgun');
  await shot(page, `${prefix}-objective-done`);
  // Only Reception's event ran here (the Docks has one on the same cells).
  await expect(message(page)).not.toContainText('Water everywhere.');
  await exitTo(page, 'Lab');
}

/** The Lab: talk to Dr. Iris and pick an answer. */
async function lab(page: Page, pick: 'medkit' | 'docks', prefix: string): Promise<void> {
  await toPlay(page);
  await page.evaluate(() => window.sfm.play.setCondition(50));
  await page.keyboard.down('KeyW');
  await expect(page.getByTestId('play-prompt')).toContainText('Talk to Dr. Iris', { timeout: 8000 });
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('dialogue-speaker')).toHaveText('Dr. Iris');
  await expect(page.getByTestId('dialogue-text')).toContainText('The lift goes down to the docks.', { timeout: 10_000 });
  await expect(page.getByTestId('dialogue-choice-0')).toContainText('Give me a medkit.');
  await expect(page.getByTestId('dialogue-choice-1')).toContainText('Take me to the docks.');
  await expect(page.getByTestId('dialogue-choice-2')).toContainText('Goodbye.');
  await shot(page, `${prefix}-dialogue`);
  if (pick === 'medkit') {
    await page.keyboard.press('Digit1');
    await expect(page.getByTestId('dialogue-text')).toContainText('Here. Stay alive.', { timeout: 10_000 });
    await page.keyboard.press('KeyE');
    await expect(page.getByTestId('dialogue')).toHaveCount(0);
    await expect.poll(async () => Number(await page.getByTestId('play-health').innerText())).toBeGreaterThan(50);
    // Episode 1's last map: its exit goes on to episode 2.
    await exitTo(page, 'Docks');
  } else {
    await page.keyboard.press('Digit2');
    await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('play-next')).toHaveText('Next map: Docks');
    await page.getByTestId('play-next').click();
  }
  expect(await onward(page)).toEqual(['story: Signal ending', 'episode complete, next: Below', 'card: Below', 'story: Below intro']);
}

/** The Docks (only its own event on the lobby's cells), the Roof, the ending. */
async function episodeTwo(page: Page, prefix: string): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await expect(page.getByTestId('play-objectives')).toHaveCount(0);
  await at(page, 21.5, 23.5, 0);
  await page.keyboard.down('KeyW');
  await expect(message(page)).toContainText('Water everywhere.', { timeout: 8000 });
  await page.keyboard.up('KeyW');
  await shot(page, `${prefix}-docks-event`);
  await expect(message(page)).not.toContainText('The lights flicker.');
  expect(await page.evaluate(() => window.sfm.play.state()!.story.fired.length)).toBe(1);
  await exitTo(page, 'Roof');
  expect(await toPlay(page)).toEqual([]);
  await exitTo(page, null);
  expect(await onward(page)).toEqual(['story: Below ending']);
  await expect(page.getByTestId('the-end')).toBeVisible();
  await expect(page.getByTestId('the-end')).toContainText('You finished');
  // The screen fades in: the picture is taken once it has.
  await page.waitForTimeout(1500);
  await shot(page, `${prefix}-the-end`);
}

test.describe.configure({ mode: 'serial' });
// A step that cannot be done fails at once, not at the end of the whole test's time.
test.use({ actionTimeout: 15_000 });

let exported = '';

test('built in the editor, played with Play: every map, both episodes, the cutscene, the note, the lobby, Dr. Iris, the ending', async ({ browser }) => {
  test.setTimeout(420_000);
  mkdirSync(SHOTS, { recursive: true });
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  // Exporting reads the app's script again; Chrome's disk cache can fail to keep it (net::ERR_CACHE_WRITE_FAILURE).
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await build(page);
  await shot(page, 'editor-built');
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity === 'error'))).toEqual([]);

  // The toolbar's Play on Reception, the first map of episode 1: the episode's title card and intro first, as players
  // see them, then the map (and its intro cutscene).
  const backToEditor = async () => {
    await page.keyboard.press('Escape');
    await page.getByTestId('play-exit').click();
    await expect(page.getByTestId('editor')).toBeVisible();
  };
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('episode-card-title')).toHaveText('The Signal');
  await shot(page, 'playtest-toolbar-card');
  expect(await toPlay(page)).toEqual(['card: The Signal', 'story: Signal intro']);
  await expect(page.getByTestId('cutscene-caption')).toHaveText('Reception. 03:00.', { timeout: 15_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('cutscene')).toHaveCount(0);
  await backToEditor();
  // "Play this map only": no card, no intro, straight into the map.
  await page.getByTestId('play-map-only').click();
  expect(await toPlay(page)).toEqual([]);
  await expect(page.getByTestId('cutscene-caption')).toHaveText('Reception. 03:00.', { timeout: 15_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('cutscene')).toHaveCount(0);
  await backToEditor();
  // Play on the Lab, further into the episode: straight in.
  await openMap(page, 'Lab');
  await page.getByTestId('play-button').click();
  expect(await toPlay(page)).toEqual([]);
  await expect(page.locator('.play-map')).toHaveText('Lab');
  await backToEditor();
  // Play on the Docks, the first map of episode 2: that episode's card and intro.
  await openMap(page, 'Docks');
  await page.getByTestId('play-button').click();
  expect(await toPlay(page)).toEqual(['card: Below', 'story: Below intro']);
  await backToEditor();
  await openMap(page, 'Reception');

  // The whole game from its title screen, in the editor: Campaigns tab → the campaign's Play.
  await openTab(page, 'campaigns');
  const camp = await page.evaluate(() => window.sfm.getProject()!.campaigns[0].id);
  await page.getByTestId(`campaign-${camp}-play`).click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await page.getByTestId('title-new').click();
  expect(await toPlay(page)).toEqual(['card: The Signal', 'story: Signal intro']);
  await reception(page, 'playtest');
  await lab(page, 'medkit', 'playtest');
  await episodeTwo(page, 'playtest');
  await page.getByTestId('the-end-exit').click();

  // Export it: the campaign is what the export plays.
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await expect(page.getByTestId('export-target')).toHaveValue(/^campaign:/);
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const out = resolve(test.info().project.outputDir, 'story-end-to-end');
  mkdirSync(out, { recursive: true });
  exported = resolve(out, `story-run-${Date.now()}.html`);
  await download.saveAs(exported);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('the exported game, opened from the file offline with the editor closed: the same chain, and "Take me to the docks" goes to episode 2', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  expect(exported).not.toBe('');
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(exported).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await shot(game, 'export-title');
  await game.getByTestId('title-new').click();
  expect(await toPlay(game)).toEqual(['card: The Signal', 'story: Signal intro']);
  await reception(game, 'export');
  await lab(game, 'docks', 'export');
  await episodeTwo(game, 'export');
  expect(errors).toEqual([]);
  await ctx.close();
});
