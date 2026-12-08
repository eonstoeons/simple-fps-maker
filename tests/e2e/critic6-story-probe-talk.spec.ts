/**
 * Critic 6 probe for STY-44: things an owner might do in a person's "What they say" that the tests don't try.
 * Writes what happened to .agents/critic6-story/probe-talk.json; asserts little (a probe).
 */
import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { clickCell, collectErrors, openTab } from './helpers';

const out: Record<string, unknown> = {};
const SHOTS = '.agents/critic6-story/shots';

async function room(page: Page, touch = false): Promise<void> {
  await page.addInitScript((t) => localStorage.setItem('sfm.play.touch', t ? 'on' : 'off'), touch);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Probe talk', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.setView({ zoom: 26, x: 20, y: 20 });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}
const type = async (page: Page, id: string, text: string) => {
  await page.getByTestId(id).fill(text);
  await page.getByTestId(id).blur();
};

test.setTimeout(120_000);
test.afterEach(() => {
  const f = '.agents/critic6-story/probe-talk.json';
  const was = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
  writeFileSync(f, JSON.stringify({ ...was, ...out }, null, 2));
});

test('P44-1: one line and two answers with replies; the line deleted (to type it again): what happens to the answers; Ctrl+Z', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  await openTab(page, 'story');
  await page.getByTestId('thing-npc').click();
  await clickCell(page, 12, 8);
  await type(page, 'prop-npc-name', 'Mara');
  await type(page, 'talk-line-0', 'Hello.');
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-0-text', 'Hi.');
  await type(page, 'talk-answer-0-reply', 'Nice to meet you.');
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-1-text', 'Bye.');
  await type(page, 'talk-answer-1-reply', 'See you.');
  const dlg = () => page.evaluate(() => window.sfm.getProject()!.story.dialogues[0].lines.map((l) => ({ text: l.text, choices: l.choices.map((c) => c.text) })));
  out.p1before = await dlg();
  // Adapted (FXC): STY-52 (from this probe) greys out the only line's delete while answers follow it, so deleting it can no
  // longer drop every answer. The probe records that instead of a click that cannot happen.
  await expect(page.getByTestId('talk-line-0-delete')).toBeDisabled();
  out.p1afterDelete = await dlg();
  out.p1panelAnswers = await page.locator('[data-testid^="talk-answer-"][data-testid$="-text"]').count();
  await page.screenshot({ path: `${SHOTS}/p44-1-after-delete.png` });
  await page.getByTestId('talk-add-line').click().catch(() => {});
  out.p1afterAddLine = await dlg();
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  out.p1afterUndo = await dlg();
  out.p1errors = errors;
});

test('P44-2: the first line typed and F5 pressed without leaving the box (F5 = Play)', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  await openTab(page, 'story');
  await page.getByTestId('thing-npc').click();
  await clickCell(page, 12, 8);
  await page.getByTestId('talk-line-0').fill('Typed, then F5.');
  let reloaded = false;
  page.on('load', () => (reloaded = true));
  await page.keyboard.press('F5');
  await page.waitForTimeout(2500);
  out.p2 = {
    reloaded,
    playing: await page.evaluate(() => !!window.sfm.play.state()),
    lineKept: await page.evaluate(() => window.sfm.getProject()?.story.dialogues.map((d) => d.lines.map((l) => l.text)) ?? null),
    stillInBox: await page.getByTestId('talk-line-0').inputValue().catch(() => null),
  };
  await page.screenshot({ path: `${SHOTS}/p44-2-f5-while-typing.png` });
  // And Ctrl+S / clicking Play right after typing.
  if (await page.evaluate(() => !!window.sfm.play.state())) await page.evaluate(() => window.sfm.play.stop());
  out.p2errors = errors;
});

test('P44-3: an answer left with no words; the checker, and the game', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  await openTab(page, 'story');
  await page.getByTestId('thing-npc').click();
  await clickCell(page, 12, 8);
  await type(page, 'prop-npc-name', 'Mara');
  await type(page, 'talk-line-0', 'Well?');
  await page.getByTestId('talk-add-answer').click();
  await page.getByTestId('talk-add-answer').click();
  await type(page, 'talk-answer-1-text', 'Fine.');
  out.p3problems = await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity} ${p.id}: ${p.message}`));
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.teleport(11.4, 8.5);
    window.sfm.play.face(0);
  });
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 10_000 });
  out.p3choices = await page.locator('[data-testid^="dialogue-choice-"]').allTextContents();
  await page.screenshot({ path: `${SHOTS}/p44-3-empty-answer.png` });
  out.p3errors = errors;
});

test('P44-4: on a touch screen: the Use button next to her, a tap on the box goes on, an answer tapped', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await room(page, true);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const t = sfm.placeThing(12, 8, 'npc', { props: { name: 'Mara' } });
    void t;
  });
  // Written in the panel as an owner does (the panel opens on the placed one).
  await page.evaluate(() => window.sfm.setTool('select'));
  await openTab(page, 'story');
  await clickCell(page, 12, 8).catch(() => {});
  const panel = await page.getByTestId('talk-section').isVisible().catch(() => false);
  out.p4panel = panel;
  if (panel) {
    await type(page, 'talk-line-0', 'Tap to go on.');
    await page.getByTestId('talk-add-line').click();
    await type(page, 'talk-line-1', 'Pick one.');
    await page.getByTestId('talk-add-answer').click();
    await type(page, 'talk-answer-0-text', 'This one.');
  }
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.teleport(11.4, 8.5);
    window.sfm.play.face(0);
  });
  await page.waitForTimeout(400);
  out.p4prompt = await page.getByTestId('play-prompt').textContent().catch(() => null);
  await page.getByTestId('touch-use').dispatchEvent('pointerdown');
  await page.waitForTimeout(300);
  out.p4started = await page.getByTestId('dialogue-text').textContent().catch(() => null);
  await page.screenshot({ path: `${SHOTS}/p44-4-touch.png` });
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 10_000 });
  await page.getByTestId('dialogue').tap();
  await page.waitForTimeout(300);
  out.p4second = await page.getByTestId('dialogue-text').textContent().catch(() => null);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 10_000 });
  await page.getByTestId('dialogue-choice-0').tap().catch(() => {});
  await page.waitForTimeout(300);
  out.p4after = await page.getByTestId('dialogue').count();
  out.p4errors = errors;
  await ctx.close();
});

test('P44-5: an older person whose dialogue has no speaker: the panel offers to show her name; a branching dialogue picked from the Story tab', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const plain = sfm.addDialogue('Old talk');
    sfm.addLine(plain, 'I was here before the update.', { voiced: false });
    sfm.placeThing(12, 8, 'npc', { props: { name: 'Old Tom', dialogue: plain } });
    const branch = sfm.addDialogue('Branching');
    const a = sfm.addLine(branch, 'Left or right?', { voiced: false });
    const l = sfm.addLine(branch, 'Left it is.', { voiced: false });
    const r = sfm.addLine(branch, 'Right it is.', { voiced: false });
    sfm.addChoice(branch, a, 'Left', { goto: l });
    sfm.addChoice(branch, a, 'Right', { goto: r });
    sfm.placeThing(16, 8, 'npc', { props: { name: 'Fork', dialogue: branch } });
  });
  await page.evaluate(() => window.sfm.setTool('select'));
  await openTab(page, 'story');
  await clickCell(page, 12, 8);
  out.p5oldNote = await page.getByTestId('talk-show-name').textContent().catch(() => null);
  out.p5oldLines = await page.locator('[data-testid^="talk-line-"]:not([data-testid$="-delete"])').count();
  await page.screenshot({ path: `${SHOTS}/p44-5-old-person.png` });
  if (out.p5oldNote) await page.getByTestId('talk-show-name').click();
  await clickCell(page, 16, 8);
  out.p5branchNote = await page.getByTestId('talk-branches').textContent().catch(() => null);
  out.p5branchShown = await page.locator('[data-testid^="talk-line-"]').count();
  await page.screenshot({ path: `${SHOTS}/p44-5-branching.png` });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.teleport(11.4, 8.5);
    window.sfm.play.face(0);
  });
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('dialogue-text')).toContainText('before the update', { timeout: 10_000 });
  out.p5oldSpeaker = await page.getByTestId('dialogue-speaker').textContent().catch(() => null);
  await page.keyboard.press('KeyE');
  await page.evaluate(() => {
    window.sfm.play.teleport(15.4, 8.5);
    window.sfm.play.face(0);
  });
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('dialogue-choice-1')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Digit2');
  await expect(page.getByTestId('dialogue-text')).toContainText('Right it is.');
  out.p5errors = errors;
});
