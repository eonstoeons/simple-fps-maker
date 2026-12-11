/**
 * Critic 7 (story) probe: STY-41, keys the story gives, set up through the visible editor only (Two Rooms template:
 * the door at 28,21 locked red, an exit in the far room). Logs what the map check and the game do.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, newProject, openTab } from './helpers';

const DIR = resolve('.agents/critic7-story');
const SHOTS = resolve(DIR, 'shots');
mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/probe-keys-${name}.png` });
const log = (...a: unknown[]) => console.log('[probe]', ...a);
const KEYPROBS = /^(locked-no-key|exit-unreachable|key-unreachable)/;
const keyProblems = (page: Page) =>
  page.evaluate((src) => {
    const re = new RegExp(src);
    return window.sfm
      .problems()
      .filter((p) => re.test(p.id))
      .map((p) => p.id.split(':')[0]);
  }, KEYPROBS.source);

async function type(page: Page, testId: string, text: string): Promise<void> {
  await page.getByTestId(testId).fill(text);
  await page.getByTestId(testId).blur();
}

async function lockedRooms(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  if (await page.getByTestId('editor').isVisible()) await page.getByRole('button', { name: 'Open', exact: true }).click();
  await newProject(page, 'Keys', 'two-rooms');
  await page.keyboard.press('v');
  await clickCell(page, 28, 21);
  await page.getByRole('radio', { name: 'Red', exact: true }).click();
  await page.keyboard.press('Escape');
  await openTab(page, 'objects');
  await page.getByTestId('thing-exit').click();
  await clickCell(page, 38, 21);
  await page.keyboard.press('Escape');
}

/** A person at (x, y) whose first answer gives the red key. */
async function guard(page: Page, x: number, y: number): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('thing-npc').click();
  await clickCell(page, x, y);
  await expect(page.getByTestId('talk-section')).toBeVisible();
  await type(page, 'prop-npc-name', 'Guard');
  await type(page, 'talk-line-0', 'Need this?');
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-0-text', 'Yes please.');
  await page.getByTestId('talk-answer-0-does').selectOption('give');
  await page.getByTestId('talk-answer-0-give').selectOption('key_red');
  await page.keyboard.press('Escape');
}

test('probe: a person in the first room gives the red key', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await lockedRooms(page);
  log('door', JSON.stringify(await page.evaluate(() => window.sfm.getCell(28, 21))));
  log('no key yet', JSON.stringify(await keyProblems(page)));
  await guard(page, 12, 21);
  log('with guard', JSON.stringify(await keyProblems(page)));
  await shot(page, '01-guard');
  // Any small map edit (a health pack in the first room), then the check again.
  await openTab(page, 'objects');
  await page.getByTestId('thing-pickup_health').click();
  await clickCell(page, 9, 18);
  await page.keyboard.press('Escape');
  log('after a map edit', JSON.stringify(await keyProblems(page)));
  await page.keyboard.press('Control+z');
  log('after undo of the edit', JSON.stringify(await keyProblems(page)));
  // Play: talk, take the key, go through, finish.
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    const g = window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'npc')!;
    p.teleport(g.x - 1.1, g.y);
    p.face(0);
    p.use(0.1);
    const d = p.dialogue();
    const line = d?.line.text ?? null;
    p.dialogueNext();
    const choices = null;
    p.choose(0);
    for (let i = 0; i < 5 && p.dialogue(); i++) p.dialogueNext();
    const keys = p.simulate({}, 0.5).keys;
    const nav = p.navDistance(38.5, 21.5);
    return { line, choices, keys, nav };
  });
  log('played', JSON.stringify(r));
  const fin = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(27.3, 21.5);
    p.face(0);
    p.use(0.2);
    let s = p.simulate({}, 1.5);
    for (let i = 0; i < 40 && !s.finished; i++) {
      s = p.simulate({ forward: 1 }, 0.25);
      if (s.x > 30) p.teleport(38.5, 21.5);
    }
    return { finished: s.finished, x: s.x, doors: s.doors.filter((d) => d.x === 28) };
  });
  log('through the door', JSON.stringify(fin));
  await page.evaluate(() => window.sfm.play.stop());
  // Delete the guard: nothing starts his dialogue now.
  await page.keyboard.press('v');
  await clickCell(page, 12, 21);
  await page.keyboard.press('Delete');
  log('guard deleted', JSON.stringify(await keyProblems(page)));
  await page.keyboard.press('Control+z');
  log('undo', JSON.stringify(await keyProblems(page)));
  log('errors', JSON.stringify(errors));
});

test('probe: the person who gives the key stands behind the locked door', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await lockedRooms(page);
  await guard(page, 34, 21);
  log('guard behind the door (as shown)', JSON.stringify(await keyProblems(page)));
  await openTab(page, 'objects');
  await page.getByTestId('thing-pickup_health').click();
  await clickCell(page, 9, 18);
  await page.keyboard.press('Escape');
  log('guard behind the door (after a map edit)', JSON.stringify(await keyProblems(page)), JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}`))));
  await shot(page, '02-guard-behind');
  // STY-67: Play is gated by the map checker (DQA-11..14): this map is refused, and the notice says why.
  await page.getByTestId('play-button').click();
  const notice = page.getByTestId('notice-dialog');
  await expect(notice.getByText('Not ready to play yet')).toBeVisible();
  log('play refused', JSON.stringify(await notice.innerText()));
  await expect(page.getByTestId('play-view')).toBeHidden();
  log('errors', JSON.stringify(errors));
});

test('probe: an event, and a cutscene an event plays, give the key', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await lockedRooms(page);
  await openTab(page, 'story');
  // A cutscene with a "give" step, played by an event at the start.
  await page.getByTestId('story-cutscenes-new').click();
  await expect(page.getByTestId('story-cutscene-dialog')).toBeVisible();
  await page.getByTestId('cutscene-add-kind').selectOption('give');
  await page.getByTestId('cutscene-add-step').click();
  const giveSel = page.locator('[data-testid^="cutscene-step-0"][data-testid$="give"]');
  log('give select count', await giveSel.count());
  if (await giveSel.count()) await giveSel.first().selectOption('key_red');
  await page.getByTestId('story-cutscene-done').click();
  log('cutscene, played by nothing', JSON.stringify(await keyProblems(page)));
  log('all problems', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}:${p.id}`))));
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('start');
  await page.getByTestId('event-add-kind').selectOption('cutscene');
  await page.getByTestId('event-add-action').click();
  const cutSel = page.getByTestId('event-action-0-cut');
  log('cut select', await cutSel.count());
  if (await cutSel.count()) {
    const opts = await cutSel.locator('option').allInnerTexts();
    log('cut options', JSON.stringify(opts));
    await cutSel.selectOption({ index: opts.length - 1 });
  }
  await page.getByTestId('story-event-done').click();
  log('cutscene played at start', JSON.stringify(await keyProblems(page)));
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.waitForTimeout(4000);
  log('keys after the cutscene', JSON.stringify(await page.evaluate(() => window.sfm.play.state()!.keys)));
  log('errors', JSON.stringify(errors));
});
