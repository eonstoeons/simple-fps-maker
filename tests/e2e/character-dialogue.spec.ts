/**
 * Talking to characters, set up the way an owner would: place someone, type what they say in their Properties
 * panel, Playtest, walk up and press E. Also: a conversation started by walking into an area, one in a cutscene,
 * talking again after it ended, a friendly person from the creature library, a dialogue written in the full
 * Dialogues window, and the same conversation in an exported game opened from the file with the editor closed.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, dragCells, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/character-dialogue';
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });

/** One long room: inside is x 5…22, y 5…12; the start is at (6, 8) facing east. */
async function room(page: Page, name: string): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.setView({ zoom: 26, x: 20, y: 20 });
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Type into a box and leave it (the panel saves on leaving). */
async function type(page: Page, testId: string, text: string): Promise<void> {
  await page.getByTestId(testId).fill(text);
  await page.getByTestId(testId).blur();
}

/** Mara, placed and written in her Properties panel: three lines, then three answers. */
async function writeMara(page: Page): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('thing-npc').click();
  await clickCell(page, 12, 8);
  // Placed: her Properties panel is open, with a box for her first line.
  await expect(page.getByTestId('talk-section')).toBeVisible();
  await type(page, 'prop-npc-name', 'Mara');
  await type(page, 'talk-line-0', 'You made it. The lift is dead.');
  await page.getByTestId('talk-add-line').click();
  await expect(page.getByTestId('talk-line-1')).toBeFocused();
  await type(page, 'talk-line-1', 'The stairs are flooded too.');
  await page.getByTestId('talk-add-line').click();
  await type(page, 'talk-line-2', 'Will you help me?');
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-0-text', "I'll help.");
  await type(page, 'talk-answer-0-reply', 'Take this medkit.');
  await page.getByTestId('talk-answer-0-does').selectOption('give');
  await page.getByTestId('talk-answer-0-give').selectOption('health');
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-1-text', 'Who are you?');
  await type(page, 'talk-answer-1-reply', 'Mara. I ran the night shift.');
  await page.getByTestId('talk-answer-1-does').selectOption('flag');
  await type(page, 'talk-answer-1-flag', 'met_mara');
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-2-text', 'Not now.');
}

/** The dialogue box shows this line (typed out in full), said by this speaker. */
async function says(page: Page, speaker: string | null, text: string): Promise<void> {
  await expect(page.getByTestId('dialogue')).toBeVisible();
  await expect(page.getByTestId('dialogue-text')).toContainText(text, { timeout: 10_000 });
  if (speaker) await expect(page.getByTestId('dialogue-speaker')).toHaveText(speaker);
  else await expect(page.getByTestId('dialogue-speaker')).toHaveCount(0);
}

/** Walk east with the keyboard until the "Talk to …" prompt shows, and stop. */
async function walkUp(page: Page, who: string): Promise<void> {
  await page.keyboard.down('KeyW');
  await expect(page.getByTestId('play-prompt')).toContainText(`Talk to ${who}`, { timeout: 8000 });
  await page.keyboard.up('KeyW');
}

const health = async (page: Page) => Number(await page.getByTestId('play-health').innerText());

/** Talk to Mara with E and go through her lines; `pick` is the answer's number key. Returns the screen's health after. */
async function talkToMara(page: Page, pick: 1 | 2 | 3, prefix: string | null): Promise<void> {
  await page.keyboard.press('KeyE');
  await says(page, 'Mara', 'You made it. The lift is dead.');
  if (prefix) await shot(page, `${prefix}-first-line`);
  // The "Talk to" prompt is not left under the box.
  await expect(page.getByTestId('play-prompt')).toHaveCount(0);
  await page.keyboard.press('KeyE');
  await says(page, 'Mara', 'The stairs are flooded too.');
  await page.keyboard.press('KeyE');
  await says(page, 'Mara', 'Will you help me?');
  const choices = page.getByTestId('dialogue-choices');
  await expect(choices).toBeVisible();
  await expect(page.getByTestId('dialogue-choice-0')).toContainText("I'll help.");
  await expect(page.getByTestId('dialogue-choice-1')).toContainText('Who are you?');
  await expect(page.getByTestId('dialogue-choice-2')).toContainText('Not now.');
  if (prefix) await shot(page, `${prefix}-answers`);
  await page.keyboard.press(`Digit${pick}`);
  if (pick === 1) {
    await says(page, 'Mara', 'Take this medkit.');
    if (prefix) await shot(page, `${prefix}-reply`);
    await page.keyboard.press('KeyE');
  } else if (pick === 2) {
    await says(page, 'Mara', 'Mara. I ran the night shift.');
    await page.keyboard.press('KeyE');
  }
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
}

test.describe.configure({ mode: 'serial' });

let exported = '';

test('a person: type what they say in the Properties panel, Playtest, walk up, press E; talk again; then export it', async ({ browser }) => {
  test.setTimeout(300_000);
  mkdirSync(SHOTS, { recursive: true });
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  // Exporting reads the app's script again; Chrome's disk cache can fail to keep it (net::ERR_CACHE_WRITE_FAILURE).
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await room(page, 'Talking');
  await writeMara(page);
  await shot(page, 'panel-written');

  // Their speaker was made from her name; the map check has nothing to say about her.
  const made = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    return { speakers: p.story.speakers.map((s) => s.name), dialogues: p.story.dialogues.length };
  });
  expect(made).toEqual({ speakers: ['Mara'], dialogues: 1 });
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.id.startsWith('npc-')))).toEqual([]);

  // "Play it" right there in the panel.
  await page.getByTestId('talk-play').click();
  await says(page, 'Mara', 'You made it.');
  await shot(page, 'panel-play-it');
  await page.locator('.dlg-preview').click();
  await expect(page.getByTestId('dialogue')).toHaveCount(0);

  // Playtest: walk up with the keyboard, E, her lines with her name, the answers; the first gives a medkit.
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.setCondition(40));
  await expect(page.getByTestId('play-health')).toHaveText('40');
  await walkUp(page, 'Mara');
  await shot(page, 'playtest-prompt');
  await talkToMara(page, 1, 'playtest');
  await expect.poll(() => health(page)).toBeGreaterThan(40);
  // Talking again after it ended: from the start; "Who are you?" turns a flag on.
  await expect(page.getByTestId('play-prompt')).toContainText('Talk to Mara');
  await talkToMara(page, 2, null);
  expect(await page.evaluate(() => window.sfm.play.state()!.story.flags)).toContain('met_mara');
  // "Not now." just ends it.
  await talkToMara(page, 3, null);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();
  await expect(page.getByTestId('play-view')).toHaveCount(0);

  // Export the game.
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const out = resolve(test.info().project.outputDir, 'character-dialogue');
  mkdirSync(out, { recursive: true });
  exported = resolve(out, `talking-${Date.now()}.html`);
  await download.saveAs(exported);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('the exported game, opened from the file offline with the editor closed: the same conversation', async ({ browser }) => {
  test.setTimeout(150_000);
  expect(exported).not.toBe('');
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(exported).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.setCondition(40));
  await walkUp(game, 'Mara');
  await shot(game, 'export-prompt');
  await talkToMara(game, 1, 'export');
  await expect.poll(() => health(game)).toBeGreaterThan(40);
  await talkToMara(game, 3, null);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('a friendly person from the creature library, a conversation in a cutscene, and one started by walking into an area', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await room(page, 'More Talking');
  // Mara, with one line.
  await openTab(page, 'story');
  await page.getByTestId('thing-npc').click();
  await clickCell(page, 9, 6);
  await type(page, 'prop-npc-name', 'Mara');
  await type(page, 'talk-line-0', 'Stay close to me.');

  // A scientist from Creatures → People. Friendly people get the same "What they say".
  await openTab(page, 'enemies');
  await page.getByTestId('things-enemies-search').fill('scientist');
  await page.getByTestId('thing-enemy_ppl_scientist').click();
  await clickCell(page, 15, 10);
  await expect(page.getByTestId('talk-section')).toBeVisible();
  await type(page, 'talk-line-0', 'The samples are ready.');
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-0-text', 'Thanks.');
  await page.getByTestId('talk-answer-0-does').selectOption('flag');
  await type(page, 'talk-answer-0-flag', 'met_scientist');
  await type(page, 'prop-npc-name', 'Dr. Vale');
  await shot(page, 'scientist-panel');

  // A dialogue written in the full Dialogues window, said by Mara: a radio call.
  await openTab(page, 'story');
  await page.getByTestId('story-dialogues-new').click();
  await expect(page.getByTestId('story-dialogue-dialog')).toBeVisible();
  await type(page, 'dialogue-name', 'Radio call');
  await type(page, 'dlg-line-0-text', 'Can you hear me? Head for the east door.');
  await page.getByTestId('dlg-line-0-speaker').selectOption({ label: 'Mara' });
  await page.getByTestId('story-dialogue-done').click();

  // Walking into the east end starts the radio call.
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('enter');
  await page.getByTestId('event-pick-area').click();
  await dragCells(page, [19, 5], [21, 12]);
  await page.getByTestId('event-add-kind').selectOption('dialogue');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-dialogue').selectOption({ label: 'Radio call' });
  await page.getByTestId('story-event-done').click();

  // A cutscene at the start with Mara's line in it.
  await page.getByTestId('story-cutscenes-new').click();
  await page.getByTestId('cutscene-add-kind').selectOption('dialogue');
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('cutscene-step-0-dialogue').selectOption({ label: 'Mara talks' });
  await page.getByTestId('story-cutscene-done').click();
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('start');
  await page.getByTestId('event-add-kind').selectOption('cutscene');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-cut').selectOption({ label: 'Cutscene' });
  await page.getByTestId('story-event-done').click();
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity !== 'info'))).toEqual([]);

  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  // The cutscene: Mara's line.
  await says(page, 'Mara', 'Stay close to me.');
  await shot(page, 'cutscene-line');
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  await expect(page.getByTestId('cutscene')).toHaveCount(0, { timeout: 10_000 });

  // Mara again, by walking up to her after the cutscene.
  await page.evaluate(() => {
    window.sfm.play.teleport(9.5, 7.6);
    window.sfm.play.face(270);
  });
  await expect(page.getByTestId('play-prompt')).toContainText('Talk to Mara');
  await page.keyboard.press('KeyE');
  await says(page, 'Mara', 'Stay close to me.');
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('dialogue')).toHaveCount(0);

  // The scientist (who strolls about): stand by him, E.
  const vale = await page.evaluate(() => window.sfm.things().find((t) => t.type === 'enemy_ppl_scientist')!.id);
  await page.evaluate((id) => {
    window.sfm.play.moveEnemy(id, 15.5, 10.5);
    window.sfm.play.teleport(14.2, 10.5);
    window.sfm.play.face(0);
  }, vale);
  await expect(page.getByTestId('play-prompt')).toContainText('Talk to Dr. Vale');
  await shot(page, 'scientist-prompt');
  await page.keyboard.press('KeyE');
  await says(page, 'Dr. Vale', 'The samples are ready.');
  await expect(page.getByTestId('dialogue-choice-0')).toContainText('Thanks.');
  await shot(page, 'scientist-talks');
  await page.keyboard.press('Digit1');
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  expect(await page.evaluate(() => window.sfm.play.state()!.story.flags)).toContain('met_scientist');

  // Walking into the east end: the radio call.
  await page.evaluate(() => {
    window.sfm.play.teleport(17.5, 8.5);
    window.sfm.play.face(0);
  });
  await page.keyboard.down('KeyW');
  await says(page, 'Mara', 'Can you hear me? Head for the east door.');
  await page.keyboard.up('KeyW');
  await shot(page, 'area-radio-call');
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  expect(errors).toEqual([]);
});
