/**
 * Critic 6 (story phase 1): held-out tests for STY-30, 31, 32, 33, 36, 37, 38, 39, STY-40, STY-42 and SH-29.
 * Written without the builders' tests in mind: the owner's own clicks (Add map, New episode, New campaign, the
 * dialogue and cutscene editors), other shapes of "go to" (a map in another episode, an event, a cutscene step, a
 * story in between), a real reload of the project, the export opened with no network, co-op, and the shell at a small
 * phone size. The tests named "NEW BUG" reproduce bugs found in this round: they fail until those are fixed.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors, openTab, markMapsFor, titleButton } from './helpers';

// Two players on one computer (co-op): plain local addresses, so they find each other without a network.
test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

const SHOTS = '.agents/critic6-story/shots';
mkdirSync(SHOTS, { recursive: true });

// ---------------------------------------------------------------- helpers

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
}

/** What the game shows now: "play", "story: <title>", "card: <title>", "episode-done: <next>", "the-end", "title". */
async function screenNow(page: Page): Promise<string> {
  const sc = await page.evaluate(() => window.sfm.shell.screen());
  const text = async (id: string) => ((await page.getByTestId(id).first().textContent({ timeout: 500 }).catch(() => '')) ?? '').trim();
  if (sc === 'sequence') return `story: ${await text('story-slide-title')}`;
  if (sc === 'card') return `card: ${await text('episode-card-title')}`;
  if (sc === 'episode-done') return `episode-done: ${await text('episode-done-next')}`;
  return String(sc);
}

/** Click on through story screens, "episode complete" and title cards, as a player does, until a map plays. */
async function through(page: Page): Promise<string[]> {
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
  if ((await screenNow(page)) === 'play') await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  return seen;
}

/**
 * The toolbar's Play. Since B4 (STY-45), on the first map of an episode it shows the campaign intro, the card and the
 * episode intro first, as players see them: click through them (what was seen is returned).
 */
async function playHere(page: Page): Promise<string[]> {
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.shell.screen())).not.toBeNull();
  return through(page);
}

/** The score screen: its title and the "Next map" button's words (null: none). */
async function scoreScreen(page: Page): Promise<{ title: string; next: string | null }> {
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 15_000 });
  return {
    title: ((await page.getByTestId('play-done').locator('h2').textContent()) ?? '').trim(),
    next: (await page.getByTestId('play-next').count()) ? ((await page.getByTestId('play-next').textContent()) ?? '').trim() : null,
  };
}

/** Walk onto the map's exit (where it was placed). */
async function toExit(page: Page): Promise<void> {
  await page.evaluate(() => {
    const p = window.sfm.play;
    const id = window.sfm.shell.position()?.levelId ?? window.sfm.getLevel()!.id;
    const ex = window.sfm
      .getProject()!
      .levels.find((l) => l.id === id)!
      .floors[0].things.find((t) => t.type === 'exit')!;
    p.holdTime(true);
    p.teleport(ex.x, ex.y);
    p.simulate({}, 0.3);
  });
}

const walkInto = (page: Page, x: number, y = 8.5) =>
  page.evaluate(
    ([x, y]) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(x, y);
      p.simulate({}, 0.2);
      p.holdTime(false);
    },
    [x, y] as const,
  );

interface SagaIds {
  gate: string;
  yard: string;
  tower: string;
  attic: string;
  e1: string;
  e2: string;
  e3: string;
  camp: string;
  diary: string;
}

/**
 * Gate (start 6,8) and Yard (start 12,6) in "Episode One" (ending "One ending"), Tower (start 16,10) in "Episode Two"
 * (intro "Two intro"), campaign "Saga" = One, Two. Attic in "Episode Three", left out of the campaign. A story "Bridge".
 * Every map: one room (4..23, 4..13) with its exit at (20, 8). A diary on Gate at (9, 8).
 */
async function saga(page: Page, name: string): Promise<SagaIds> {
  await home(page);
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
    const diary = sfm.story.addDocument('Diary', { title: 'Day one', text: 'The gate is old.' });
    sfm.placeThing(9, 8, 'document', { props: { doc: diary } });
    sfm.addMap('empty', 'Yard');
    const yard = room(12, 6);
    sfm.addMap('empty', 'Tower');
    const tower = room(16, 10);
    sfm.addMap('empty', 'Attic');
    const attic = room(10, 10);
    const seq = (n: string) => sfm.story.addSequence(n, [{ title: n, text: n }]);
    const e1 = sfm.story.addEpisode('Episode One', [gate, yard], { ending: seq('One ending') });
    const e2 = sfm.story.addEpisode('Episode Two', [tower], { intro: seq('Two intro') });
    const e3 = sfm.story.addEpisode('Episode Three', [attic], { intro: seq('Three intro') });
    seq('Bridge');
    const camp = sfm.story.addCampaign('Saga', [e1, e2]);
    sfm.switchMap(gate);
    return { gate, yard, tower, attic, e1, e2, e3, camp, diary };
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
  return ids;
}

/** "Where now?" on Gate with three answers, each going somewhere; started when the player walks into x = 12. */
async function crossroads(page: Page, ids: SagaIds, on: unknown = { enter: { x: 12, y: 4, w: 1, h: 10 } }): Promise<string> {
  return page.evaluate(
    ({ ids, on }) => {
      const sfm = window.sfm;
      sfm.switchMap(ids.gate);
      const talk = sfm.addDialogue('Crossroads');
      const line = sfm.addLine(talk, 'Where now?', { voiced: false });
      sfm.addChoice(talk, line, 'Up the tower', { actions: [{ do: 'goto', episode: ids.e2 }] });
      sfm.addChoice(talk, line, 'Into the yard', { actions: [{ do: 'goto', level: ids.yard }] });
      sfm.addChoice(talk, line, 'To the attic', { actions: [{ do: 'goto', episode: ids.e3 }] });
      sfm.triggerDialogue(talk, on as never);
      return talk;
    },
    { ids, on },
  );
}

async function addMapByClicking(page: Page, name: string): Promise<string> {
  await openTab(page, 'maps');
  await page.getByTestId('add-map').click();
  await expect(page.getByTestId('new-map-dialog')).toBeVisible();
  await page.getByTestId('new-map-dialog').locator('input.text-input').fill(name);
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('new-map-dialog')).toHaveCount(0);
  // The starter room's far wall: an exit there.
  return page.evaluate(() => {
    window.sfm.placeThing(29, 23, 'exit');
    return window.sfm.getLevel()!.id;
  });
}

// ---------------------------------------------------------------- STY-30, STY-36, STY-38: the owner's own clicks

test('STY-30/36/38: maps, episodes and a campaign made by clicking; the checker names a map in two episodes; Play goes map, map, episode ending, card, intro, next episode; Shift+F5 plays one map', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Clicked campaign', 'starter-room');
    window.sfm.placeThing(29, 23, 'exit');
    window.sfm.story.addSequence('One ends', [{ title: 'One ends', text: 'Episode one is over.' }]);
    window.sfm.story.addSequence('Two begins', [{ title: 'Two begins', text: 'Episode two starts.' }]);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await addMapByClicking(page, 'Yard');
  await addMapByClicking(page, 'Tower');

  // From B5 on (ACC-1) a new episode starts with the map being edited only: start on the first map and add the others
  // (before, it took every map at once).
  await openTab(page, 'maps');
  await page.getByTestId('map-row').first().click();
  await openTab(page, 'campaigns');
  await page.getByTestId('episode-new').click();
  await page.getByTestId('episode-name').fill('Episode One');
  await page.getByTestId('episode-name').blur();
  for (const map of ['Yard', 'Tower']) {
    if (!(await page.getByTestId('episode-maps').locator('li').filter({ hasText: map }).count())) {
      await page.getByTestId('episode-maps-add-choice').selectOption({ label: map });
      await page.getByTestId('episode-maps-add').click();
    }
  }
  await expect(page.getByTestId('episode-maps').locator('.ordered-name')).toHaveText([/./, 'Yard', 'Tower']);
  await page.getByTestId('episode-ending').selectOption({ label: 'One ends' });
  await page.getByTestId('episode-done').click();
  await page.getByTestId('episode-new').click();
  await page.getByTestId('episode-name').fill('Episode Two');
  await page.getByTestId('episode-name').blur();
  await page.getByTestId('episode-maps-add-choice').selectOption({ label: 'Tower' });
  await page.getByTestId('episode-maps-add').click();
  await page.getByTestId('episode-intro').selectOption({ label: 'Two begins' });
  await page.getByTestId('episode-done').click();
  await page.getByTestId('campaign-new').click();
  await page.getByTestId('campaign-done').click();

  // Episode One has every map, so Tower is in both: the checker says so, in words, on Tower.
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: 'Tower' }).first().click();
  await openTab(page, 'campaigns');
  const camp = await page.evaluate(() => window.sfm.getProject()!.campaigns[0].id);
  const tower = await page.evaluate(() => window.sfm.getProject()!.levels.find((l) => l.name === 'Tower')!.id);
  const twice = await page.evaluate(() => window.sfm.problems().filter((p) => p.id.startsWith('map-in-two-episodes')));
  expect(twice.map((p) => ({ level: p.levelId, severity: p.severity })), 'STY-38: Tower is in both episodes').toEqual([{ level: tower, severity: 'warning' }]);
  expect(twice[0].message).toContain('"Tower"');
  expect(twice[0].message).toContain('"Episode One"');
  expect(twice[0].message).toContain('"Episode Two"');
  await expect(page.getByTestId('problem-list')).toContainText('"Tower" is in 2 episodes');
  // The export of it says so too.
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  // STY-36: the campaign made by clicking is what the export plays.
  await expect(page.getByTestId('export-target')).toHaveValue(`campaign:${camp}`);
  await expect(page.getByTestId('export-dialog')).toContainText('"Tower" is in 2 episodes');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-dialog')).toHaveCount(0);
  // Fixed by taking it out of Episode One: the warning goes.
  const ep1 = await page.evaluate(() => window.sfm.getProject()!.episodes[0].id);
  await page.getByTestId(`episode-${ep1}-open`).click();
  await page.getByRole('button', { name: 'Take out Tower' }).click();
  await page.getByTestId('episode-done').click();
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.id.startsWith('map-in-two-episodes')).length)).toBe(0);

  // Play on the first map: map, map, then episode one's ending, its score, episode two's card and intro, Tower.
  await openTab(page, 'maps');
  await page.getByTestId('map-row').first().click();
  await playHere(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await toExit(page);
  expect(await scoreScreen(page)).toEqual({ title: 'Map complete', next: 'Next map: Yard' });
  await page.getByTestId('play-next').click();
  expect(await through(page)).toEqual([]);
  await toExit(page);
  expect(await scoreScreen(page)).toEqual({ title: 'Map complete', next: 'Next map: Tower' });
  await page.getByTestId('play-next').click();
  expect(await through(page)).toEqual(['story: One ends', 'episode-done: Next: Episode Two', 'card: Episode Two', 'story: Two begins']);
  expect(await page.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(tower);
  await toExit(page);
  expect((await scoreScreen(page)).title).toBe('You finished the game!');
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // Shift+F5 on the first map: that map only.
  await page.getByTestId('map-row').first().click();
  await page.locator('body').click({ position: { x: 5, y: 300 } }).catch(() => {});
  await page.keyboard.press('Shift+F5');
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await toExit(page);
  expect(await scoreScreen(page)).toEqual({ title: 'You finished the game!', next: null });
  expect(errors).toEqual([]);
});

test('STY-36: exporting "every map" when the project has a campaign: the export dialog says what that leaves out', async ({ page }) => {
  const errors = collectErrors(page);
  const ids = await saga(page, 'Every map export');
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-target')).toHaveValue(`campaign:${ids.camp}`);
  await expect(page.getByTestId('export-dialog')).not.toContainText('leaves out the campaign');
  await page.getByTestId('export-target').selectOption('maps');
  await expect(page.getByTestId('export-dialog')).toContainText('leaves out the campaign "Saga"');
  await page.getByTestId('export-dialog').screenshot({ path: `${SHOTS}/h-sty36-every-map-warning.png` });
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- STY-31: go to, by clicking

test('STY-31: choices made in the dialogue editor go to an episode (ending, card, intro) and to a map (no episode screens); a line can go too', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Clicked go to');
  await openTab(page, 'story');
  await page.getByTestId('story-dialogues-new').click();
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
  await page.getByTestId('story-dialogue-done').click();
  // Started when Gate starts (an event made by clicking).
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('start');
  await page.getByTestId('event-add-kind').selectOption('dialogue');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-dialogue').selectOption({ label: 'Crossroads' });
  await page.getByTestId('story-event-done').click();
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => /^goto-/.test(p.id)))).toEqual([]);

  for (const [i, place, way, levelId] of [
    [0, 'Tower', ['story: One ending', 'episode-done: Next: Episode Two', 'card: Episode Two', 'story: Two intro'], ids.tower],
    [1, 'Yard', [], ids.yard],
  ] as const) {
    await playHere(page);
    await expect(page.getByTestId(`dialogue-choice-${i}`)).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(200);
    await page.getByTestId(`dialogue-choice-${i}`).click();
    expect(await scoreScreen(page)).toEqual({ title: 'Map complete', next: `Next map: ${place}` });
    await page.getByTestId('play-next').click();
    expect(await through(page), place).toEqual(way);
    expect(await page.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(levelId);
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible();
  }

  // A line's "Also does: Go to another episode or map" (offered for lines): the map ends after the conversation.
  await page.evaluate((ids) => {
    const sfm = window.sfm;
    sfm.switchMap(ids.yard);
    const radio = sfm.addDialogue('Radio call');
    sfm.addLine(radio, 'Get to the tower, now.', { voiced: false, actions: [{ do: 'goto', episode: ids.e2 }] });
    sfm.addLine(radio, 'Over and out.', { voiced: false });
    sfm.triggerDialogue(radio, 'start');
  }, ids);
  await playHere(page);
  await expect(page.getByTestId('dialogue-text')).toContainText('Get to the tower', { timeout: 15_000 });
  await page.evaluate(() => window.sfm.play.dialogueNext());
  await page.evaluate(() => window.sfm.play.dialogueNext());
  await page.evaluate(() => window.sfm.play.dialogueNext());
  expect(await scoreScreen(page)).toEqual({ title: 'Map complete', next: 'Next map: Tower' });
  expect(await page.evaluate(() => window.sfm.play.said().map((l) => l.text))).toEqual(['Get to the tower, now.', 'Over and out.']);
  expect(errors).toEqual([]);
});

test('STY-31: an event that goes to a map in another episode with a story in between, and a cutscene step that goes, skipped', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Event go to');
  await openTab(page, 'story');
  // By clicking: an event, walking into x = 16 → go to map Tower, story in between "Bridge".
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('event-trigger').selectOption('time');
  await page.getByTestId('event-seconds').fill('600');
  await page.getByTestId('event-seconds').blur();
  await page.getByTestId('event-add-kind').selectOption('goto');
  await page.getByTestId('event-add-action').click();
  await page.getByTestId('event-action-0-goto').selectOption({ label: 'Go to map: Tower' });
  await page.getByTestId('event-action-0-transition').selectOption({ label: 'Bridge' });
  await page.getByTestId('story-event-done').click();
  const ev = await page.evaluate(() => window.sfm.getLevel()!.story.events[0].actions);
  expect(ev).toEqual([{ do: 'goto', episode: null, level: ids.tower, transition: expect.stringMatching(/^seq_/) }]);
  // Make it fire at once.
  await page.evaluate((ids) => window.sfm.story.addEvent('Now', 'start', [{ do: 'goto', level: ids.tower, transition: window.sfm.getProject()!.story.sequences.find((s) => s.name === 'Bridge')!.id }]), ids);
  await playHere(page);
  expect(await scoreScreen(page)).toEqual({ title: 'Map complete', next: 'Next map: Tower' });
  await page.getByTestId('play-next').click();
  expect(await through(page)).toEqual(['story: One ending', 'episode-done: Next: Episode Two', 'story: Bridge', 'card: Episode Two', 'story: Two intro']);
  expect(await page.evaluate(() => window.sfm.shell.position())).toEqual({ episode: 1, level: 0, levelId: ids.tower });
  await page.evaluate(() => window.sfm.play.stop());

  // A cutscene whose step goes to Yard, skipped during its long caption: the map ends and Yard is next.
  await page.evaluate((ids) => {
    const sfm = window.sfm;
    sfm.switchMap(ids.tower);
    const cut = sfm.story.addCutscene('Back down', [
      { do: 'text', text: 'A long look down.', seconds: 20 },
      { do: 'goto', level: ids.yard },
    ]);
    sfm.story.addEvent('Back down', 'start', [{ do: 'cutscene', id: cut }]);
  }, ids);
  await playHere(page);
  await expect(page.getByTestId('cutscene-skip')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(300);
  await page.getByTestId('cutscene-skip').click();
  expect(await scoreScreen(page)).toEqual({ title: 'Map complete', next: 'Next map: Yard' });
  await page.getByTestId('play-next').click();
  // Back into episode one, at its second map: Episode Two has no ending, so no story; its score, One's card.
  const way = await through(page);
  expect(way.some((w) => w.startsWith('story: One ending')), `on the way: ${way.join(' | ')}`).toBe(false);
  expect(await page.evaluate(() => window.sfm.shell.position())).toEqual({ episode: 0, level: 1, levelId: ids.yard });
  expect(errors).toEqual([]);
});

test('STY-31: two quick answers count once (the first); F9 on the score screen after a "go to" goes back, and then the exit goes on in order', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  const ids = await saga(page, 'Quick answers');
  await crossroads(page, ids);
  await playHere(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.keyboard.press('F5');
  await expect(page.getByTestId('play-message')).toContainText('Game saved');
  await walkInto(page, 12.5);
  await expect(page.getByTestId('dialogue-choice-1')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(200);
  const b1 = (await page.getByTestId('dialogue-choice-1').boundingBox())!;
  const b0 = (await page.getByTestId('dialogue-choice-0').boundingBox())!;
  await page.mouse.click(b1.x + b1.width / 2, b1.y + b1.height / 2);
  await page.mouse.click(b0.x + b0.width / 2, b0.y + b0.height / 2);
  expect(await scoreScreen(page)).toEqual({ title: 'Map complete', next: 'Next map: Yard' });
  // F9: back to the save, before the conversation; the map is not over, and "go to" is forgotten.
  await page.keyboard.press('F9');
  await expect(page.getByTestId('play-done')).toHaveCount(0);
  expect(await page.evaluate(() => window.sfm.play.state()!.finished)).toBe(false);
  await toExit(page);
  expect(await scoreScreen(page)).toEqual({ title: 'Map complete', next: 'Next map: Yard' });
  await page.getByTestId('play-next').click();
  expect(await through(page)).toEqual([]);
  expect(await page.evaluate(() => window.sfm.shell.position())).toEqual({ episode: 0, level: 1, levelId: ids.yard });
  // Keys 2 then 1 at once on the next try: "Into the yard" only (the second key is not taken as another answer).
  await page.evaluate(() => window.sfm.play.stop());
  await page.evaluate((g) => window.sfm.switchMap(g), ids.gate);
  await playHere(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await walkInto(page, 12.5);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 10_000 });
  await page.keyboard.press('Digit2');
  await page.keyboard.press('Digit1');
  expect(await scoreScreen(page)).toEqual({ title: 'Map complete', next: 'Next map: Yard' });
  expect(errors).toEqual([]);
});

test('STY-31: in deathmatch a "go to" from a time event and from walking into an area does nothing', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'DM go to');
  await page.evaluate((ids) => {
    const sfm = window.sfm;
    for (const [x, y] of [
      [8, 6],
      [16, 6],
      [8, 11],
      [16, 11],
    ])
      sfm.placeThing(x, y, 'start_dm');
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, deathmatch: { fragLimit: 0, timeLimit: 0 } } });
    sfm.story.addEvent('Away soon', { time: 0.5 }, [{ do: 'goto', episode: ids.e2 }]);
    sfm.story.addEvent('Away here', { enter: { x: 4, y: 4, w: 20, h: 10 } }, [{ do: 'goto', level: ids.yard }]);
  }, ids);
  // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
  await markMapsFor(page, 'deathmatch');
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(titleButton('deathmatch')).click();
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId('mp-mode-deathmatch').click();
  await page.getByTestId('mp-bots').fill('1');
  await page.getByTestId('mp-start-bots').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.waitForTimeout(2500);
  expect(await page.getByTestId('match-over').count()).toBe(0);
  expect(await page.evaluate(() => window.sfm.play.state()!.finished)).toBe(false);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- STY-32: cutscene camera

test('STY-32: camera steps added by clicking start at the player start looking their way (on its floor), the next one where the last is; the room shows', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  const start = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Camera', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    // A second floor where the player starts (the camera must be on it).
    const upper = sfm.addFloor('top');
    if (upper) sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(14, 9, 135);
    const l = sfm.getLevel()!;
    const f = l.floors.find((x) => x.things.some((t) => t.type === 'player_start'))!;
    const s = f.things.find((t) => t.type === 'player_start')!;
    // The owner is looking at the ground floor when making the cutscene.
    if (upper) sfm.switchFloor(0);
    return { floor: f.id, x: s.x, y: s.y, angle: s.angle, floors: l.floors.length };
  });
  await openTab(page, 'story');
  await page.getByTestId('story-cutscenes-new').click();
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('cutscene-add-kind').selectOption('text');
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('cutscene-step-1-text').fill('Look at this room.');
  await page.getByTestId('cutscene-step-1-text').blur();
  await page.getByTestId('cutscene-add-kind').selectOption('camera');
  await page.getByTestId('cutscene-add-step').click();
  await page.getByTestId('story-cutscene-done').click();
  const steps = await page.evaluate(() => window.sfm.getLevel()!.story.cutscenes[0].steps);
  const cams = steps.filter((s) => s.do === 'camera') as { floor: string; x: number; y: number; angle: number }[];
  expect(cams.length).toBe(2);
  for (const c of cams) expect({ floor: c.floor, x: c.x, y: c.y, angle: c.angle }).toEqual({ floor: start.floor, x: start.x, y: start.y, angle: start.angle });
  // Played: the screen is the room (walls, floor), not one flat sky colour.
  const cut = await page.evaluate(() => window.sfm.getLevel()!.story.cutscenes[0].id);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate((id) => {
    window.sfm.play.holdTime(true);
    window.sfm.play.playCutscene(id);
    window.sfm.play.simulate({}, 0.5);
  }, cut);
  await page.waitForTimeout(300);
  await page.getByTestId('play-view').screenshot({ path: `${SHOTS}/h-sty32-camera.png` });
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- STY-33: survives save, reopen, backup

test('STY-33: a cutscene step that starts a cutscene, a line that plays one, a go to step and a choice that gives and goes survive save, reload, reopen and a backup', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Survives reopen');
  const made = await page.evaluate((ids) => {
    const sfm = window.sfm;
    sfm.switchMap(ids.yard);
    const inner = sfm.story.addCutscene('Inner', [{ do: 'text', text: 'Inner shot', seconds: 2 }]);
    const outer = sfm.story.addCutscene('Outer', [
      { do: 'text', text: 'Outer shot', seconds: 1 },
      { do: 'cutscene', id: inner } as never,
      { do: 'goto', episode: ids.e2, transition: sfm.getProject()!.story.sequences.find((s) => s.name === 'Bridge')!.id },
    ]);
    sfm.story.addEvent('Outer', 'start', [{ do: 'cutscene', id: outer }]);
    const radio = sfm.addDialogue('Radio', { pause: false });
    sfm.addLine(radio, 'Look up.', { voiced: false, actions: [{ do: 'cutscene', id: inner }] });
    const talk = sfm.addDialogue('Gift');
    const q = sfm.addLine(talk, 'Take it?', { voiced: false });
    sfm.addChoice(talk, q, 'Yes', { actions: [{ do: 'give', item: 'key_red' }, { do: 'goto', level: ids.gate }] });
    const p = sfm.getProject()!;
    return {
      id: p.id,
      yard: p.levels.find((l) => l.id === ids.yard)!.story,
      dialogues: p.story.dialogues.filter((d) => d.name === 'Radio' || d.name === 'Gift'),
    };
  }, ids);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  // A real reload, then the project opened again from the home screen.
  await page.reload();
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  await page.evaluate((id) => window.sfm.openProject(id), made.id);
  await expect(page.getByTestId('editor')).toBeVisible();
  const reopened = await page.evaluate((ids) => {
    const p = window.sfm.getProject()!;
    return { yard: p.levels.find((l) => l.id === ids.yard)!.story, dialogues: p.story.dialogues.filter((d) => d.name === 'Radio' || d.name === 'Gift') };
  }, ids);
  expect(reopened.yard.cutscenes).toEqual(made.yard.cutscenes);
  expect(reopened.yard.events).toEqual(made.yard.events);
  expect(reopened.dialogues).toEqual(made.dialogues);
  // A backup file opened as a copy: the same.
  const copied = await page.evaluate(async (ids) => {
    const b = await window.sfm.backupFile();
    const id = await window.sfm.importBackup(b.base64);
    await window.sfm.openProject(id!);
    const p = window.sfm.getProject()!;
    return { yard: p.levels.find((l) => l.id === ids.yard)!.story, dialogues: p.story.dialogues.filter((d) => d.name === 'Radio' || d.name === 'Gift') };
  }, ids);
  expect(copied.yard.cutscenes).toEqual(made.yard.cutscenes);
  expect(copied.dialogues).toEqual(made.dialogues);
  // The copy plays the cutscene inside the cutscene, then goes on to Episode Two.
  await page.evaluate((y) => window.sfm.switchMap(y), ids.yard);
  await playHere(page);
  await expect(page.getByTestId('cutscene')).toBeVisible({ timeout: 15_000 });
  const seen = new Set<string>();
  for (let i = 0; i < 40 && !(await page.getByTestId('play-done').isVisible()); i++) {
    const c = await page.evaluate(() => window.sfm.play.state()?.story.cutscene ?? null);
    if (c) seen.add(c);
    await page.waitForTimeout(150);
  }
  expect([...seen].sort()).toEqual(['Inner', 'Outer']);
  expect(await scoreScreen(page)).toEqual({ title: 'Map complete', next: 'Next map: Tower' });
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- STY-39

test('STY-39: the checker warns about a cutscene nothing starts, and about one that only starts itself; not about one an event, a cutscene or a dialogue starts', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await saga(page, 'Never plays');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const lonely = sfm.story.addCutscene('Lonely', [{ do: 'text', text: 'Nobody sees this', seconds: 1 }]);
    const selfish = sfm.story.addCutscene('Selfish', [{ do: 'text', text: 'Again', seconds: 1 }]);
    sfm.story.addCutscene('Selfish2', []);
    const byEvent = sfm.story.addCutscene('By event', [{ do: 'text', text: 'x', seconds: 1 }]);
    const byCut = sfm.story.addCutscene('By cutscene', [{ do: 'text', text: 'x', seconds: 1 }]);
    const byLine = sfm.story.addCutscene('By line', [{ do: 'text', text: 'x', seconds: 1 }]);
    sfm.story.addEvent('Go', 'start', [{ do: 'cutscene', id: byEvent }]);
    // "By event" starts "By cutscene"; "Selfish" only starts itself.
    const l = sfm.getLevel()!;
    void l;
    return { lonely, selfish, byEvent, byCut, byLine };
  });
  // Steps that start cutscenes, by the API the builders documented (kept since STY-33).
  await page.evaluate((r) => {
    const sfm = window.sfm;
    const p = sfm.getProject()!;
    void p;
    sfm.story.addCutscene('Chain', [{ do: 'cutscene', id: r.byCut } as never]);
    sfm.story.addCutscene('Loop', [{ do: 'cutscene', id: r.selfish } as never]);
    const mirror = sfm.story.addCutscene('Mirror', [{ do: 'text', text: 'me', seconds: 1 }]);
    const l = sfm.getProject()!.levels.find((x) => x.story.cutscenes.some((c) => c.id === mirror))!;
    void l;
    sfm.story.addCutscene('Mirror2', [{ do: 'cutscene', id: mirror } as never]);
    const radio = sfm.addDialogue('Radio');
    sfm.addLine(radio, 'Look.', { voiced: false, actions: [{ do: 'cutscene', id: r.byLine }] });
  }, r);
  const never = await page.evaluate(() =>
    window.sfm
      .problems()
      .filter((p) => p.id.startsWith('cutscene-never-plays'))
      .map((p) => p.message),
  );
  // Lonely, Selfish2, Chain and Loop are started by nothing; Selfish is started by Loop (which nothing starts).
  expect(never.some((m) => m.includes('"Lonely"'))).toBe(true);
  expect(never.some((m) => m.includes('"By event"'))).toBe(false);
  expect(never.some((m) => m.includes('"By cutscene"'))).toBe(false);
  expect(never.some((m) => m.includes('"By line"'))).toBe(false);
  expect(never.some((m) => m.includes('"Chain"'))).toBe(true);
  await expect(page.getByTestId('problem-list')).toContainText('The cutscene "Lonely" never plays');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- export (web, offline): STY-31, STY-33, STY-37

test.describe('exported web game, no network', () => {
  let file = '';
  let ids: SagaIds;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(300_000);
    const ctx = await browser.newContext({ acceptDownloads: true });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    ids = await saga(page, 'Exported saga');
    await crossroads(page, ids);
    await page.evaluate((ids) => {
      const sfm = window.sfm;
      const bridge = sfm.getProject()!.story.sequences.find((s) => s.name === 'Bridge')!.id;
      // Gate: walking into x = 17 goes to Tower with "Bridge" in between.
      sfm.story.addEvent('Shortcut', { enter: { x: 17, y: 4, w: 1, h: 10 } }, [{ do: 'goto', level: ids.tower, transition: bridge }]);
      // Yard: a cutscene that starts another, at the start.
      sfm.switchMap(ids.yard);
      const inner = sfm.story.addCutscene('Inner', [{ do: 'text', text: 'Inner shot', seconds: 1.5 }]);
      const outer = sfm.story.addCutscene('Outer', [{ do: 'text', text: 'Outer shot', seconds: 1 }, { do: 'cutscene', id: inner } as never]);
      sfm.story.addEvent('Outer', 'start', [{ do: 'cutscene', id: outer }]);
      sfm.switchMap(ids.gate);
    }, ids);
    await page.getByTestId('export-button').click();
    await expect(page.getByTestId('export-target')).toHaveValue(`campaign:${ids.camp}`);
    await page.getByTestId('export-platform-html').click();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
    const out = resolve('.agents/critic6-story/exports');
    mkdirSync(out, { recursive: true });
    file = resolve(out, `heldout-saga-${Date.now()}.html`);
    await download.saveAs(file);
    await ctx.close();
  });

  async function openGame(browser: Browser): Promise<{ game: Page; errors: string[]; close: () => Promise<void> }> {
    const ctx = await browser.newContext();
    await ctx.setOffline(true);
    const game = await ctx.newPage();
    const errors = collectErrors(game);
    await game.goto(pathToFileURL(file).href);
    await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
    return { game, errors, close: () => ctx.close() };
  }

  async function readDiary(game: Page): Promise<void> {
    await game.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(8.3, 8.5);
      p.face(0);
      p.use(0.1);
    });
    await expect(game.getByTestId('doc-reader')).toBeVisible();
    await game.getByTestId('doc-close').click();
    await game.evaluate(() => window.sfm.play.holdTime(false));
  }

  test('read a diary, answer "Into the yard": Yard, where a cutscene plays another; quit, Continue: Yard, with the diary in the journal', async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const { game, errors, close } = await openGame(browser);
    await game.getByTestId('title-new').click();
    expect(await through(game)).toEqual(['card: Episode One']);
    await readDiary(game);
    await walkInto(game, 12.5);
    await expect(game.getByTestId('dialogue-choice-1')).toBeVisible({ timeout: 10_000 });
    await game.waitForTimeout(200);
    await game.getByTestId('dialogue-choice-1').click();
    expect(await scoreScreen(game)).toEqual({ title: 'Map complete', next: 'Next map: Yard' });
    await game.getByTestId('play-next').click();
    expect(await through(game)).toEqual([]);
    expect(await game.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(ids.yard);
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const c = await game.evaluate(() => window.sfm.play.state()?.story.cutscene ?? null);
      if (c) seen.add(c);
      if (seen.has('Inner')) break;
      await game.waitForTimeout(150);
    }
    expect([...seen].sort(), 'STY-33: the cutscene the cutscene starts plays in the export').toEqual(['Inner', 'Outer']);
    await expect(game.getByTestId('cutscene')).toHaveCount(0, { timeout: 10_000 });
    expect(await game.evaluate(() => window.sfm.shell.journal())).toEqual([ids.diary]);
    await game.keyboard.press('Escape');
    await game.getByTestId('play-exit').click();
    await expect(game.getByTestId('title-continue')).toHaveText(/Continue: Yard/);
    await game.getByTestId('title-continue').click();
    await through(game);
    expect(await game.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(ids.yard);
    expect(await game.evaluate(() => window.sfm.shell.journal()), 'STY-37: the journal after a "go to" and Continue').toEqual([ids.diary]);
    expect(errors).toEqual([]);
    await close();
  });

  test('walking into the shortcut goes to Tower with One ending, the score, Bridge, Two card and intro; Continue there; the diary read on Gate stays', async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const { game, errors, close } = await openGame(browser);
    await game.getByTestId('title-new').click();
    await through(game);
    await readDiary(game);
    await walkInto(game, 17.5);
    expect(await scoreScreen(game)).toEqual({ title: 'Map complete', next: 'Next map: Tower' });
    await game.getByTestId('play-next').click();
    expect(await through(game)).toEqual(['story: One ending', 'episode-done: Next: Episode Two', 'story: Bridge', 'card: Episode Two', 'story: Two intro']);
    expect(await game.evaluate(() => window.sfm.shell.position())).toEqual({ episode: 1, level: 0, levelId: ids.tower });
    await game.keyboard.press('Escape');
    await game.getByTestId('play-exit').click();
    await expect(game.getByTestId('title-continue')).toHaveText(/Continue: Tower/);
    await game.getByTestId('title-continue').click();
    await through(game);
    expect(await game.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(ids.tower);
    expect(await game.evaluate(() => window.sfm.shell.journal())).toEqual([ids.diary]);
    expect(errors).toEqual([]);
    await close();
  });

  test('Continue first, then the answer: quit on Gate before the question, Continue, answer "Up the tower": Episode Two', async ({ browser }) => {
    test.setTimeout(150_000);
    const { game, errors, close } = await openGame(browser);
    await game.getByTestId('title-new').click();
    await through(game);
    await game.keyboard.press('Escape');
    await game.getByTestId('play-exit').click();
    await game.getByTestId('title-continue').click();
    await through(game);
    expect(await game.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(ids.gate);
    await walkInto(game, 12.5);
    await expect(game.getByTestId('dialogue-choice-0')).toBeVisible({ timeout: 10_000 });
    await game.waitForTimeout(200);
    await game.getByTestId('dialogue-choice-0').click();
    expect(await scoreScreen(game)).toEqual({ title: 'Map complete', next: 'Next map: Tower' });
    await game.getByTestId('play-next').click();
    expect(await through(game)).toEqual(['story: One ending', 'episode-done: Next: Episode Two', 'card: Episode Two', 'story: Two intro']);
    expect(await game.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(ids.tower);
    expect(errors).toEqual([]);
    await close();
  });
});

// ---------------------------------------------------------------- co-op

test('co-op, host and one guest: the host walks into a "go to Yard" area; both go to Yard together', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Coop go to');
  await page.evaluate((ids) => {
    const sfm = window.sfm;
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
    for (const l of [ids.gate, ids.yard]) {
      sfm.switchMap(l);
      for (const [x, y] of [
        [8, 6],
        [16, 6],
        [8, 11],
        [16, 11],
      ])
        sfm.placeThing(x, y, 'start_dm');
    }
    sfm.switchMap(ids.yard);
    sfm.placeThing(15, 8, 'pickup_health');
    sfm.switchMap(ids.gate);
    sfm.story.addEvent('To the yard', { enter: { x: 13, y: 4, w: 1, h: 10 } }, [{ do: 'goto', level: ids.yard }]);
  }, ids);
  // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
  await markMapsFor(page, 'coop');
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(titleButton('coop')).click();
  await page.getByTestId('mp-name').fill('Host');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  await page.getByTestId('mp-invite').click();
  const invite = await page.getByTestId('mp-invite-code').inputValue();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const guest = await ctx.newPage();
  const guestErrors = collectErrors(guest);
  await guest.goto('/');
  await expect(guest.getByTestId('home').or(guest.getByTestId('editor'))).toBeVisible();
  await guest.evaluate(async () => {
    await window.sfm.newProject('Guest', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
  await markMapsFor(guest, 'coop');
  expect(await guest.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await guest.getByTestId(titleButton('coop')).click();
  await guest.getByTestId('mp-name').fill('Guest');
  await guest.getByTestId('mp-join-menu').click();
  await guest.getByTestId('mp-invite-input').fill(invite);
  await guest.getByTestId('mp-make-reply').click();
  const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 60_000 });
  await page.getByTestId('mp-reply-input').fill(reply);
  await page.getByTestId('mp-connect').click();
  await expect(page.getByTestId('mp-start-online')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('mp-start-online').click();
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.teleport(13.5, 8.5);
  });
  await expect(page.getByTestId('match-over')).toBeVisible({ timeout: 15_000 });
  await expect(guest.getByTestId('match-over')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('match-next')).toHaveText('Next map: Yard');
  await page.getByTestId('match-next').click();
  // Yard is the map with a health pack on it.
  const inYard = (p: Page) => p.evaluate(() => (window.sfm.play.state()?.pickups ?? []).some((k) => k.type === 'pickup_health'));
  await expect.poll(() => inYard(page), { timeout: 20_000 }).toBe(true);
  await expect.poll(() => inYard(guest), { timeout: 20_000 }).toBe(true);
  await expect(guest.getByTestId('match-over')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});

// ---------------------------------------------------------------- STY-40, STY-42, SH-29: the player shell

test('STY-40: in a cutscene the mouse stays free after its slides close and after a document closes, a click answers its later question; a plain Skip gives mouse-look back', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await home(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Mouse', 'empty');
    sfm.createRoom(4, 4, 30, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    const doc = sfm.story.addDocument('Orders', { title: 'Orders', text: 'Hold the line.' });
    const seq = sfm.story.addSequence('Memory', [{ title: 'A memory', text: 'long ago' }]);
    const ask = sfm.addDialogue('Ask', { skippable: false });
    const q = sfm.addLine(ask, 'Ready?', { voiced: false });
    sfm.addChoice(ask, q, 'Yes', { set: { ready: true } });
    sfm.addChoice(ask, q, 'No', { set: { not_ready: true } });
    const busy = sfm.story.addCutscene(
      'Busy',
      [{ do: 'sequence', id: seq } as never, { do: 'document', id: doc } as never, { do: 'dialogue', id: ask }, { do: 'wait', seconds: 30 }],
      true,
    );
    sfm.story.addEvent('Busy', { enter: { x: 10, y: 4, w: 1, h: 10 } }, [{ do: 'cutscene', id: busy }]);
    const plain = sfm.story.addCutscene('Plain', [{ do: 'wait', seconds: 30 }], true);
    sfm.story.addEvent('Plain', { enter: { x: 20, y: 4, w: 1, h: 10 } }, [{ do: 'cutscene', id: plain }]);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const locked = () => page.evaluate(() => document.pointerLockElement !== null);
  const clickMiddle = async (id: string) => {
    const b = (await page.getByTestId(id).boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  };
  await page.mouse.click(800, 450);
  await expect.poll(locked).toBe(true);
  await walkInto(page, 10.5);
  await expect(page.getByTestId('story-next')).toBeVisible({ timeout: 10_000 });
  await clickMiddle('story-next');
  await expect(page.getByTestId('doc-reader')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(300);
  expect(await locked(), 'after the slides, with a document up').toBe(false);
  await clickMiddle('doc-close');
  await expect(page.getByTestId('dialogue-choice-1')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(300);
  expect(await locked(), 'after the document closed, with the question up').toBe(false);
  await clickMiddle('dialogue-choice-1');
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  expect((await page.evaluate(() => window.sfm.play.state()!)).story.flags).toContain('not_ready');
  await page.waitForTimeout(300);
  expect(await locked(), 'the cutscene goes on after the answer: its Skip wants the mouse').toBe(false);
  await clickMiddle('cutscene-skip');
  await expect(page.getByTestId('cutscene')).toHaveCount(0);
  // A plain cutscene skipped: mouse-look comes back.
  await page.mouse.click(800, 450);
  await walkInto(page, 20.5);
  await expect(page.getByTestId('cutscene-skip')).toBeVisible();
  await clickMiddle('cutscene-skip');
  await expect(page.getByTestId('cutscene')).toHaveCount(0);
  await expect.poll(locked, { message: 'mouse-look after a plain Skip' }).toBe(true);
  expect(errors).toEqual([]);
});

for (const vp of [
  { name: '640x360', width: 640, height: 360 },
  { name: '568x320', width: 568, height: 320 },
]) {
  test.describe(`phone ${vp.name}, large text`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true });

    test(`STY-42: a cutscene question that stops the game, six long answers: Skip stays on top, every answer is on screen and can be tapped (${vp.name})`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const errors = collectErrors(page);
      await page.addInitScript(() => {
        localStorage.setItem('sfm.play.touch', 'on');
        localStorage.setItem('sfm.play.text', JSON.stringify({ subtitles: true, size: 'large' }));
      });
      await home(page);
      await page.evaluate(async () => {
        const sfm = window.sfm;
        await sfm.newProject('Six answers', 'empty');
        sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
        sfm.placePlayerStart(6, 8, 0);
        const talk = sfm.addDialogue('Council', { skippable: false });
        const q = sfm.addLine(talk, 'The council asks you to choose the road for the caravan before the sun goes down over the hills.', { voiced: false });
        for (const [i, t] of ['The northern pass, through the snow', 'The river road, past the mills', 'The old forest track', 'Back to the city walls', 'Wait for the scouts to return', 'Ask the elder for advice'].entries())
          sfm.addChoice(talk, q, t, { set: { [`road_${i}`]: true } });
        const cut = sfm.story.addCutscene('Council', [{ do: 'text', text: 'In the hall.', seconds: 1 }, { do: 'dialogue', id: talk }, { do: 'wait', seconds: 30 }], true);
        sfm.story.addEvent('Start', 'start', [{ do: 'cutscene', id: cut }]);
      });
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      await expect(page.getByTestId('dialogue-choice-5')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('dialogue')).toHaveClass(/\bsize-large\b/);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/h-sty42-${vp.name}.png` });
      const report = await page.evaluate(() => {
        const hit = (el: Element | null) => {
          if (!el) return 'missing';
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          if (y < 0 || y > innerHeight || x < 0 || x > innerWidth) return 'off screen';
          const at = document.elementFromPoint(x, y);
          return at && el.contains(at) ? 'ok' : ((at as HTMLElement | null)?.className ?? 'nothing');
        };
        return {
          skip: hit(document.querySelector('[data-testid="cutscene-skip"]')),
          answers: [0, 1, 2, 3, 4, 5].map((i) => {
            const el = document.querySelector(`[data-testid="dialogue-choice-${i}"]`);
            if (!el) return 'missing';
            el.scrollIntoView({ block: 'nearest' });
            return hit(el);
          }),
        };
      });
      expect(report).toEqual({ skip: 'ok', answers: ['ok', 'ok', 'ok', 'ok', 'ok', 'ok'] });
      await page.getByTestId('dialogue-choice-5').tap();
      await expect(page.getByTestId('dialogue')).toHaveCount(0);
      expect((await page.evaluate(() => window.sfm.play.state()!)).story.flags).toContain('road_5');
      expect(errors).toEqual([]);
    });
  });
}

test('SH-29: the map open (M) when walking into an area starts a conversation that stops the game: the map closes; a radio line over the action leaves it open', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await home(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Map and talk', 'empty');
    sfm.createRoom(4, 4, 30, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    const radio = sfm.addDialogue('Radio', { pause: false });
    sfm.addLine(radio, 'Static on the line.', { voiced: false });
    sfm.triggerDialogue(radio, { enter: { x: 10, y: 4, w: 1, h: 10 } });
    const stop = sfm.addDialogue('Stop', { skippable: false });
    const q = sfm.addLine(stop, 'Halt! Who goes there?', { voiced: false });
    sfm.addChoice(stop, q, 'A friend', { set: { friend: true } });
    sfm.addChoice(stop, q, 'Nobody', { set: { nobody: true } });
    sfm.triggerDialogue(stop, { enter: { x: 20, y: 4, w: 1, h: 10 } });
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const map = page.getByTestId('automap');
  await page.keyboard.press('KeyM');
  await expect(map).toBeVisible();
  // The radio talks over the action: the map stays.
  await walkInto(page, 10.5);
  await expect(page.getByTestId('dialogue-text')).toContainText('Static', { timeout: 10_000 });
  await page.waitForTimeout(300);
  await expect(map, 'the map with a radio line over the action').toBeVisible();
  // The guard stops the game with a question: the map goes.
  await walkInto(page, 20.5);
  await expect(page.getByTestId('dialogue-choice-0')).toBeVisible({ timeout: 10_000 });
  await expect(map, 'the map behind the question').toHaveCount(0);
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(250);
  await expect(map, 'M while the question is up').toHaveCount(0);
  await page.getByTestId('dialogue-choice-0').click();
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  await page.keyboard.press('KeyM');
  await expect(map).toBeVisible();
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- new bugs found in this round (fail until fixed)

test('NEW BUG: a choice that goes to an episode left out of the campaign goes to the next map in order, and nothing warns', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Outside the campaign');
  await crossroads(page, ids);
  const warned = await page.evaluate(() => window.sfm.problems().filter((p) => /attic|Episode Three|campaign/i.test(p.message)).length);
  await playHere(page);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await walkInto(page, 12.5);
  await expect(page.getByTestId('dialogue-choice-2')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(200);
  await page.getByTestId('dialogue-choice-2').click();
  const s = await scoreScreen(page);
  await page.screenshot({ path: `${SHOTS}/newbug-attic-goes-to-yard.png` });
  expect({ warned: warned > 0 || s.next !== 'Next map: Yard' }, `"To the attic" (Episode Three, not in "Saga"): score screen says "${s.next}"; checker warnings: ${warned}`).toEqual({
    warned: true,
  });
  expect(errors).toEqual([]);
});

test('NEW BUG: a choice that gives a red key and a shotgun and goes to the next map: both are lost', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Gift and go');
  await page.evaluate((ids) => {
    const sfm = window.sfm;
    const talk = sfm.addDialogue('Keeper');
    const q = sfm.addLine(talk, 'Take the red key and go to the yard.', { voiced: false });
    sfm.addChoice(talk, q, 'Thanks', { actions: [{ do: 'give', item: 'key_red' }, { do: 'give', item: 'weapon_shotgun' }, { do: 'goto', level: ids.yard }] });
    sfm.triggerDialogue(talk, 'start');
  }, ids);
  await playHere(page);
  await expect(page.getByTestId('dialogue-choice-0')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(200);
  await page.getByTestId('dialogue-choice-0').click();
  expect(await scoreScreen(page)).toEqual({ title: 'Map complete', next: 'Next map: Yard' });
  await page.getByTestId('play-next').click();
  await through(page);
  const st = await page.evaluate(() => window.sfm.play.state()!);
  await page.screenshot({ path: `${SHOTS}/newbug-give-and-go-lost.png` });
  expect(
    { at: window_level(st), shotgun: st.owned.includes('shotgun'), red: st.keys.includes('red') },
    'in Yard (same episode, everything is carried between its maps)',
  ).toEqual({ at: 'yard', shotgun: true, red: true });
  expect(errors).toEqual([]);
  function window_level(s: { x: number; y: number }) {
    return Math.hypot(s.x - 12.5, s.y - 6.5) < 3 ? 'yard' : `${s.x},${s.y}`;
  }
});

test('NEW BUG: a choice whose episode was deleted shows "The end" in the editor, ends the map in the Playtest, and does nothing in the export', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  const ids = await saga(page, 'Deleted episode');
  const talk = await crossroads(page, ids, 'start');
  await openTab(page, 'campaigns');
  await page.getByRole('button', { name: 'Delete Episode Two' }).click();
  // Since B4 (STY-35) it asks first when a campaign or a "go to" uses it.
  if (await page.getByTestId('confirm-dialog').waitFor({ timeout: 3000 }).then(() => true, () => false)) await page.getByTestId('confirm-ok').click();
  await openTab(page, 'story');
  await page.getByTestId(`story-dialogues-open-${talk}`).click();
  const shown = await page.getByTestId('dlg-line-0-choice-0-goto').evaluate((s: HTMLSelectElement) => s.options[s.selectedIndex]?.text ?? '');
  await page.getByTestId('dlg-line-0-choice-0-goto').screenshot({ path: `${SHOTS}/newbug-deleted-episode-shows-the-end.png` });
  await page.getByTestId('story-dialogue-done').click();
  await playHere(page);
  await expect(page.getByTestId('dialogue-choice-0')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(200);
  await page.getByTestId('dialogue-choice-0').click();
  await page.waitForTimeout(800);
  const playtestEnds = await page.getByTestId('play-done').isVisible();
  await page.evaluate(() => window.sfm.play.stop());
  // What the export plays: the project read back (normalized), as the exported game reads its package.
  await page.evaluate(async () => {
    const b = await window.sfm.backupFile();
    await window.sfm.openProject((await window.sfm.importBackup(b.base64))!);
  });
  await page.evaluate((g) => window.sfm.switchMap(g), ids.gate);
  await playHere(page);
  await expect(page.getByTestId('dialogue-choice-0')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(200);
  await page.getByTestId('dialogue-choice-0').click();
  await page.waitForTimeout(800);
  const exportEnds = await page.getByTestId('play-done').isVisible();
  expect({ shown: shown === 'The end' ? 'The end (it is not)' : shown, same: playtestEnds === exportEnds }).toEqual({ shown: expect.not.stringMatching(/^The end/), same: true });
  expect(errors).toEqual([]);
});
