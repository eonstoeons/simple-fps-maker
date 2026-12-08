/**
 * Critic 6 (story phase 1) probes: "go to" made by clicking (a dialogue choice, an event, a cutscene step), cutscenes
 * made by clicking, and what survives save, reopen and export. Records; the held-out file asserts.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { collectErrors, openTab } from './helpers';

const SHOTS = '.agents/critic6-story/shots';
const OUT = resolve('.agents/critic6-story/exports');
mkdirSync(SHOTS, { recursive: true });
mkdirSync(OUT, { recursive: true });
const LOG = '.agents/critic6-story/probe-goto.json';
const log: Record<string, unknown> = existsSync(LOG) ? JSON.parse(readFileSync(LOG, 'utf8')) : {};
const note = (k: string, v: unknown) => {
  log[k] = v;
  writeFileSync(LOG, JSON.stringify(log, null, 2));
};

export async function screenNow(page: Page): Promise<string> {
  const sc = await page.evaluate(() => window.sfm.shell.screen());
  const text = async (id: string) => ((await page.getByTestId(id).first().textContent({ timeout: 500 }).catch(() => '')) ?? '').trim();
  if (sc === 'sequence') return `story: ${await text('story-slide-title')}`;
  if (sc === 'card') return `card: ${await text('episode-card-title')}`;
  if (sc === 'episode-done') return `episode-done: ${await text('episode-done-next')}`;
  return String(sc);
}

export async function through(page: Page): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < 20; i++) {
    const now = await screenNow(page);
    if (now === 'play' || now === 'the-end' || now === 'title') break;
    seen.push(now);
    if (now.startsWith('story: ')) await page.getByTestId('story-next').click();
    else if (now.startsWith('card: ')) await page.getByTestId('episode-card-go').click();
    else if (now.startsWith('episode-done')) await page.getByTestId('episode-done-go').click();
    await expect.poll(() => screenNow(page)).not.toBe(now);
  }
  return seen;
}

/** Gate (6,8) and Yard (12,6) in Episode One, Tower (16,10) in Episode Two, campaign "Saga". Exits at (20,8). */
async function saga(page: Page, name: string) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const ids = await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    const room = (x: number, y: number) => {
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(x, y, 90);
      sfm.placeThing(20, 8, 'exit');
      return sfm.getLevel()!.id;
    };
    const gate = room(6, 8);
    sfm.addMap('empty', 'Yard');
    const yard = room(12, 6);
    sfm.addMap('empty', 'Tower');
    const tower = room(16, 10);
    const seq = (n: string) => sfm.story.addSequence(n, [{ title: n, text: n }]);
    const e1 = sfm.story.addEpisode('Episode One', [gate, yard], { ending: seq('One ending') });
    const e2 = sfm.story.addEpisode('Episode Two', [tower], { intro: seq('Two intro'), ending: seq('Two ending') });
    seq('Bridge');
    const camp = sfm.story.addCampaign('Saga', [e1, e2], { ending: seq('Saga ending') });
    sfm.switchMap(gate);
    return { gate, yard, tower, e1, e2, camp };
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
  return ids;
}

/** The owner makes the "Where now?" dialogue by clicking, and an event that starts it when Gate starts. */
async function crossroadsByUi(page: Page): Promise<string> {
  await openTab(page, 'story');
  await page.getByTestId('story-dialogues-new').click();
  await expect(page.getByTestId('story-dialogue-dialog')).toBeVisible();
  await page.getByTestId('dialogue-name').fill('Crossroads');
  await page.getByTestId('dialogue-name').blur();
  if ((await page.getByTestId('dlg-line-0').count()) === 0) await page.getByTestId('dialogue-add-line').click();
  await page.getByTestId('dlg-line-0-text').fill('Where now?');
  await page.getByTestId('dlg-line-0-text').blur();
  await page.getByTestId('dlg-line-0-add-choice').click();
  await page.getByTestId('dlg-line-0-add-choice').click();
  await page.getByTestId('dlg-line-0-choice-0-text').fill('Up the tower');
  await page.getByTestId('dlg-line-0-choice-0-text').blur();
  await page.getByTestId('dlg-line-0-choice-1-text').fill('Into the yard');
  await page.getByTestId('dlg-line-0-choice-1-text').blur();
  await page.getByTestId('dlg-line-0-choice-0-goto').selectOption({ label: 'Go to episode: Episode Two' });
  await page.getByTestId('dlg-line-0-choice-1-goto').selectOption({ label: 'Go to map: Yard' });
  await page.getByTestId('dlg-line-0').screenshot({ path: `${SHOTS}/p2-choice-goes.png` });
  await page.getByTestId('story-dialogue-done').click();
  const talk = await page.evaluate(() => window.sfm.dialogues().find((d) => d.name === 'Crossroads')!.id);
  await page.getByTestId('story-events-new').click();
  await expect(page.getByTestId('story-event-dialog')).toBeVisible();
  await page.getByTestId('event-trigger').selectOption('start');
  await page.getByTestId('event-add-kind').selectOption('dialogue');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-dialogue').selectOption({ label: 'Crossroads' });
  await page.getByTestId('story-event-done').click();
  return talk;
}

async function answerByMouse(page: Page, i: number) {
  await expect(page.getByTestId(`dialogue-choice-${i}`)).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(200);
  await page.getByTestId(`dialogue-choice-${i}`).click();
}

test('P2: a choice made by clicking goes to Episode Two (with its ending and intro) and to Yard', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Clicked choices');
  const talk = await crossroadsByUi(page);
  note('P2 saved choices', await page.evaluate((t) => window.sfm.dialogues().find((d) => d.id === t)!.lines[0].choices, talk));
  note('P2 problems', await page.evaluate(() => window.sfm.problems().map((p) => `${p.id}: ${p.message}`)));
  await page.getByTestId('play-button').click();
  // Adapted (FXC): since STY-45 (critic approved, story critic 6) the editor's Play on an episode's first map shows its card and intro first, as players see them: go through them.
  await through(page);
  await answerByMouse(page, 0);
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
  const doneText = await page.getByTestId('play-done').textContent();
  const locked = await page.evaluate(() => !!document.pointerLockElement);
  await page.screenshot({ path: `${SHOTS}/p2-done-to-tower.png` });
  await page.getByTestId('play-next').click();
  const way = await through(page);
  const pos = await page.evaluate(() => window.sfm.shell.position());
  note('P2 tower', { doneText, locked, way, pos, expected: ids.tower });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.getByTestId('play-button').click();
  await through(page);
  await answerByMouse(page, 1);
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
  const doneText2 = await page.getByTestId('play-done').textContent();
  await page.getByTestId('play-next').click();
  const way2 = await through(page);
  const pos2 = await page.evaluate(() => window.sfm.shell.position());
  note('P2 yard', { doneText2, way2, pos2, expected: ids.yard });
  note('P2 errors', errors);
});

test('P3: a cutscene made by clicking (camera + caption + go to) displays the room and goes where it says', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Clicked cutscene');
  await openTab(page, 'story');
  await page.getByTestId('story-cutscenes-new').click();
  await expect(page.getByTestId('story-cutscene-dialog')).toBeVisible();
  await page.getByTestId('cutscene-add-step').click(); // camera (the default)
  await page.getByTestId('cutscene-add-kind').selectOption('text');
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('cutscene-step-1-text').fill('The gate opens.');
  await page.getByTestId('cutscene-step-1-text').blur();
  // A second camera step: where does it start?
  await page.getByTestId('cutscene-add-kind').selectOption('camera');
  await page.getByTestId('cutscene-add-step').click();
  // Then go to Episode Two.
  await page.getByTestId('cutscene-add-kind').selectOption('goto');
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('cutscene-step-3-goto').selectOption({ label: 'Go to episode: Episode Two' });
  await page.getByTestId('cutscene-step-3-transition').selectOption({ label: 'Bridge' });
  await page.getByTestId('story-cutscene-dialog').screenshot({ path: `${SHOTS}/p3-cutscene-dialog.png` });
  await page.getByTestId('story-cutscene-done').click();
  const cut = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    const start = l.floors[0].things.find((t) => t.type === 'player_start')!;
    return { start: { x: start.x, y: start.y, angle: start.angle }, cut: l.story.cutscenes[0], floor: l.floors[0].id };
  });
  note('P3 cutscene', cut);
  note('P3 problems before event', await page.evaluate(() => window.sfm.problems().map((p) => `${p.id}: ${p.message}`)));
  // Event: map starts → play it (by clicking).
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('start');
  await page.getByTestId('event-add-kind').selectOption('cutscene');
  await page.getByTestId('event-add-action').click();
  const cutOptions = await page.getByTestId('event-action-0-cut').locator('option').allTextContents();
  await page.getByTestId('event-action-0-cut').selectOption({ index: 1 });
  await page.getByTestId('story-event-done').click();
  note('P3 cut options', cutOptions);
  note('P3 problems after event', await page.evaluate(() => window.sfm.problems().map((p) => `${p.id}: ${p.message}`)));
  await page.getByTestId('play-button').click();
  await through(page);
  await expect(page.getByTestId('cutscene')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/p3-cutscene-first-shot.png` });
  const st = await page.evaluate(() => window.sfm.play.state()!);
  note('P3 in cutscene', { cutscene: st.story.cutscene, cam: (st as unknown as { camera?: unknown }).camera ?? null, x: st.x, y: st.y });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${SHOTS}/p3-cutscene-caption.png` });
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 20_000 });
  const doneText = await page.getByTestId('play-done').textContent();
  await page.getByTestId('play-next').click();
  const way = await through(page);
  note('P3 after', { doneText, way, pos: await page.evaluate(() => window.sfm.shell.position()), expected: ids.tower });
  note('P3 errors', errors);
});

test('P4: Play on the last map of the last episode: does the Playtest ever show that episode\'s ending and the campaign\'s ending?', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Last ending');
  await page.evaluate((t) => window.sfm.switchMap(t), ids.tower);
  await page.getByTestId('play-button').click();
  // B4 (STY-45): Tower is the first map of Episode Two, so its card and intro come first.
  await expect.poll(() => page.evaluate(() => window.sfm.shell.screen())).not.toBeNull();
  const first = await through(page);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(20.5, 8.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
  const done = {
    title: await page.getByTestId('play-done').locator('h2').textContent(),
    buttons: await page.getByTestId('play-done').locator('button').allTextContents(),
  };
  await page.screenshot({ path: `${SHOTS}/p4-last-map-playtest.png` });
  // Enter = the main button.
  await page.getByTestId('play-from-start').click().catch(() => {});
  await page.waitForTimeout(800);
  const after = await screenNow(page).catch(() => 'n/a');
  note('p4', { before: first, done, afterMain: after, errors });
});
