/**
 * 0.6: story (slides, notes, events, cutscenes, signs, computers,
 * artifacts), episodes and campaigns from the title screen, windows, and
 * phone controls settings.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/story-shots';
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

/** An empty project with one long room: inside is x 5…22, y 5…12. The start is at (6, 8) facing east. */
async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

const at = (page: Page, x: number, y: number, angle: number) =>
  page.evaluate(
    ([x, y, angle]) => {
      window.sfm.play.teleport(x, y);
      window.sfm.play.face(angle);
      return window.sfm.play.simulate({}, 0.05);
    },
    [x, y, angle] as const,
  );

test('a story: title screen, opening slides, a note to read, an event with a cutscene', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Story Test');
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    const floor = sfm.floors()[0].id;
    const opening = sfm.story.addSequence('Opening', [
      { title: 'Night Shift', subtext: 'Sector 7 · 03:12', text: 'The lights went out an hour ago.' },
      { title: 'Alone', text: 'Nobody answers the radio.' },
    ]);
    sfm.story.setMapStory({ intro: opening });
    const diary = sfm.story.addDocument('Diary', {
      kind: 'diary',
      title: 'Day 14',
      author: 'R. Vance',
      pages: [
        { text: '# Day 14\nThe **door** at the end will not open.', image: null },
        { text: 'They are in the walls.', image: null },
      ],
    });
    const note = sfm.placeThing(9, 8, 'document', { props: { doc: diary } })!;
    const cut = sfm.story.addCutscene('Look back', [
      { do: 'camera', floor, x: 20.5, y: 8.5, angle: 180, pitch: 0, seconds: 0.5 },
      { do: 'text', text: 'Something moves behind you.', seconds: 3 },
    ]);
    sfm.story.addEvent('Halfway', { kind: 'enter', area: { floor, x: 15, y: 5, w: 2, h: 8 } }, [
      { do: 'message', text: 'You feel watched.' },
      { do: 'cutscene', id: cut },
    ]);
    return { opening, diary, note, cut };
  });
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity === 'error').length)).toBe(0);

  // The Story tab lists all of it.
  await openTab(page, 'story');
  await expect(page.getByTestId('story-events')).toContainText('Halfway');
  await expect(page.getByTestId('story-cutscenes')).toContainText('Look back');
  await expect(page.getByTestId('story-seqs')).toContainText('Opening');
  await expect(page.getByTestId('story-docs')).toContainText('Diary');
  await page.screenshot({ path: `${SHOTS}/01-story-tab.png` });

  // Play the game from its title screen.
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.getByTestId('title-name')).toHaveText('Story Test');
  await page.screenshot({ path: `${SHOTS}/02-title.png` });
  await page.getByTestId('title-new').click();
  // The map's introduction: two slides.
  await expect(page.getByTestId('story-sequence')).toBeVisible();
  await expect(page.getByTestId('story-slide-title')).toHaveText('Night Shift');
  await page.screenshot({ path: `${SHOTS}/03-slide.png` });
  await page.getByTestId('story-next').click();
  await expect(page.getByTestId('story-slide-title')).toHaveText('Alone');
  await page.getByTestId('story-next').click();
  await expect(page.getByTestId('story-sequence')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));

  // Walk up to the note and read it.
  await at(page, 8.3, 8.5, 0);
  await expect(page.getByTestId('play-prompt')).toContainText('Read');
  await page.evaluate(() => window.sfm.play.use());
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await expect(page.getByTestId('doc-title')).toHaveText('Day 14');
  await page.screenshot({ path: `${SHOTS}/04-note.png` });
  await page.getByTestId('doc-next').click();
  await expect(page.getByTestId('doc-reader')).toContainText('They are in the walls.');
  await page.getByTestId('doc-close').click();
  await expect(page.getByTestId('doc-reader')).toBeHidden();
  let s = await state(page);
  expect(s.story.read).toContain(ids.note);
  expect(await page.evaluate(() => window.sfm.shell.journal())).toContain(ids.diary);

  // Walking into the area: a message, then the cutscene with its caption.
  await at(page, 15.5, 8.5, 0);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.1));
  expect(s.story.fired.length).toBe(1);
  await expect(page.getByTestId('play-message')).toContainText('You feel watched.');
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.8));
  expect(s.story.cutscene).toBe('Look back');
  await expect(page.getByTestId('cutscene-caption')).toHaveText('Something moves behind you.');
  await page.screenshot({ path: `${SHOTS}/05-cutscene.png` });
  await page.getByTestId('cutscene-skip').click();
  await expect(page.getByTestId('cutscene')).toBeHidden();
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.05));
  expect(s.story.cutscene).toBeNull();

  // The game goes on after the cutscene (it does not pause by itself), and the journal keeps what was read.
  expect((await state(page)).paused).toBe(false);
  await page.keyboard.press('j');
  await expect(page.getByTestId('journal')).toContainText('Day 14');
  await page.getByTestId('journal-close').click();
  expect(errors).toEqual([]);
});

test('signs, a wall computer and an artifact that works as a key', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Things');
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    const log = sfm.story.addDocument('Log', { kind: 'computer', title: 'SYSTEM LOG', pages: [{ text: 'Reactor offline.', image: null }] });
    const sign = sfm.placeThing(5, 6, 'sign', { angle: 180, props: { template: 'exit', text: 'EXIT' } });
    const post = sfm.placeThing(12, 6, 'sign_post', { props: { template: 'warning', text: 'DANGER' } });
    const term = sfm.placeThing(5, 10, 'terminal', { angle: 180, props: { doc: log } });
    const idol = sfm.placeThing(10, 8, 'artifact', { props: { name: 'Red Idol', text: 'Warm to the touch.', key: 'red' } });
    return { log, sign, post, term, idol };
  });
  expect(ids.sign && ids.post && ids.term && ids.idol).toBeTruthy();
  await openTab(page, 'story');
  await page.screenshot({ path: `${SHOTS}/06-story-things.png` });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  let s = await state(page);
  expect(s.story.walls).toBe(2);
  expect(s.story.posts).toBe(1);
  await at(page, 7.5, 6.5, 180);
  expect((await page.evaluate(() => window.sfm.play.sample())).coverage).toBeGreaterThan(0.5);
  await page.screenshot({ path: `${SHOTS}/07-sign.png` });
  // The wall computer shows its document as a screen.
  await at(page, 5.6, 10.5, 180);
  await page.evaluate(() => window.sfm.play.use());
  await expect(page.getByTestId('doc-reader')).toContainText('Reactor offline.');
  await expect(page.locator('.doc-sheet.doc-screen')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/08-computer.png` });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('doc-reader')).toBeHidden();
  // The artifact: look at it, take it, and it gives the red key.
  await at(page, 9.2, 8.5, 0);
  await page.evaluate(() => window.sfm.play.use());
  await expect(page.getByTestId('artifact-view')).toBeVisible();
  await expect(page.getByTestId('artifact-name')).toHaveText('Red Idol');
  await page.screenshot({ path: `${SHOTS}/09-artifact.png` });
  await page.getByTestId('artifact-take').click();
  await expect(page.getByTestId('artifact-view')).toBeHidden();
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.05));
  expect(s.story.collected).toContain(ids.idol);
  expect(s.keys).toContain('red');
  expect(errors).toEqual([]);
});

test('episodes and a campaign made in the editor play from the title screen to the end', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Campaign Test');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(20, 8, 'exit');
    sfm.addMap('empty', 'Second Map');
    sfm.createRoom(4, 4, 12, 8);
    sfm.placePlayerStart(6, 7, 0);
    sfm.placeThing(13, 7, 'exit');
    sfm.switchMap(sfm.getProject()!.levels[0].id);
  });
  await openTab(page, 'campaigns');
  // The first episode starts with the map being edited only; Add puts the second map after it.
  await page.getByTestId('episode-new').click();
  await expect(page.getByTestId('episode-dialog')).toBeVisible();
  await expect(page.getByTestId('episode-maps').locator('.ordered-name')).toHaveCount(1);
  await expect(page.getByTestId('episode-maps-item-0')).not.toContainText('Second Map');
  await page.getByTestId('episode-maps-add-choice').selectOption({ label: 'Second Map' });
  await page.getByTestId('episode-maps-add').click();
  await expect(page.getByTestId('episode-maps-item-1')).toContainText('Second Map');
  await page.getByTestId('episode-name').fill('The Facility');
  await page.getByTestId('episode-name').blur();
  await page.screenshot({ path: `${SHOTS}/10-episode.png` });
  await page.getByTestId('episode-done').click();
  await page.getByTestId('campaign-new').click();
  await expect(page.getByTestId('campaign-dialog')).toBeVisible();
  await expect(page.getByTestId('campaign-episodes-item-0')).toContainText('The Facility');
  await page.getByTestId('campaign-name').fill('Lights Out');
  await page.getByTestId('campaign-name').blur();
  await page.screenshot({ path: `${SHOTS}/11-campaign.png` });
  const p = await page.evaluate(() => window.sfm.getProject()!);
  expect(p.campaigns[0].name).toBe('Lights Out');
  expect(p.episodes[0].levels.length).toBe(2);
  // Play it.
  await page.getByTestId('campaign-play').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.getByTestId('title-name')).toHaveText('Lights Out');
  await page.getByTestId('title-difficulty-hard').click();
  await page.getByTestId('title-new').click();
  await expect(page.getByTestId('episode-card')).toBeVisible();
  await expect(page.getByTestId('episode-card-title')).toHaveText('The Facility');
  await page.screenshot({ path: `${SHOTS}/12-episode-card.png` });
  await page.getByTestId('episode-card-go').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  expect((await state(page)).difficulty).toBe('hard');
  await page.evaluate(() => window.sfm.play.holdTime(true));
  await at(page, 20.5, 8.5, 0);
  await expect(page.getByTestId('play-done')).toBeVisible();
  await page.getByTestId('play-next').click();
  await expect.poll(() => page.evaluate(() => window.sfm.shell.position()?.level)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.x)).toBe(6.5);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  await at(page, 13.5, 7.5, 0);
  await expect(page.getByTestId('play-done')).toContainText('You finished the game!');
  await page.getByTestId('play-from-start').click();
  await expect(page.getByTestId('the-end')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/13-the-end.png` });
  await page.getByTestId('the-end-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});

test('windows: cut into a wall with the Window tool, seen and shot through, not walked through', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Windows', 'empty');
    sfm.createRoom(4, 4, 10, 10);
    sfm.createRoom(13, 4, 10, 10);
    sfm.placePlayerStart(8, 8, 0);
    sfm.placeThing(18, 8, 'enemy_soldier');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect((await page.evaluate(() => window.sfm.getCell(13, 8)))!.kind).toBe('wall');
  await page.keyboard.press('w');
  await expect(page.getByTestId('opt-window-size')).toBeVisible();
  await clickCell(page, 13, 8);
  const c = (await page.evaluate(() => window.sfm.getCell(13, 8)))!;
  expect(c.kind).toBe('floor');
  expect(c.window).toBe(true);
  expect(c.floorHeight).toBe(3);
  expect(c.ceilingHeight).toBe(6);
  // A window in the middle of a room is refused, with the reason.
  await clickCell(page, 8, 8);
  expect((await page.evaluate(() => window.sfm.getCell(8, 8)))!.window).toBeFalsy();
  await page.screenshot({ path: `${SHOTS}/14-window-map.png` });
  // Windows do not count as places the player cannot reach.
  expect(
    await page.evaluate(() => {
      const w = window.sfm.getLevel()!.floors[0].width;
      return window.sfm.problems().filter((p) => p.id.startsWith('unreachable') && (p.cells ?? []).includes(8 * w + 13)).length;
    }),
  ).toBe(0);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  let s = await at(page, 11.5, 8.5, 0);
  expect((await page.evaluate(() => window.sfm.play.sample())).coverage).toBeGreaterThan(0.5);
  await page.screenshot({ path: `${SHOTS}/15-window-game.png` });
  // The soldier on the other side sees the player through it, and a shot through it hits him.
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  expect(s.enemies[0].sees).toBe(true);
  const before = s.enemies[0].health;
  await page.evaluate(() => window.sfm.play.setCondition(100, 100));
  s = await page.evaluate(() => window.sfm.play.fire(0.05));
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.3));
  expect(s.enemies[0].health).toBeLessThan(before);
  // Walking into it goes nowhere.
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 2));
  expect(s.x).toBeLessThan(13);
  // Nobody can walk around to the other room.
  expect(await page.evaluate(() => window.sfm.play.navDistance(18.5, 8.5))).toBe(-1);
  // Clicking a window again fills it back in.
  await page.evaluate(() => window.sfm.play.stop());
  await page.keyboard.press('w');
  await clickCell(page, 13, 8);
  expect((await page.evaluate(() => window.sfm.getCell(13, 8)))!.kind).toBe('wall');
  expect(errors).toEqual([]);
});

test('phone controls: the game settings tab and arranging the buttons', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Phone Settings');
  await page.evaluate(() => window.sfm.setTool('select'));
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Phone controls').click();
  await expect(page.getByTestId('gs-touch')).toBeVisible();
  await page.getByTestId('gs-touch-mode').getByText('Always').click();
  expect((await page.evaluate(() => window.sfm.gameSettings())).touch.mode).toBe('on');
  await page.getByTestId('gs-touch-edit').click();
  await expect(page.getByTestId('touch-layout-editor')).toBeVisible();
  const fire = page.getByTestId('tle-fire');
  const box = (await fire.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 150, box.y - 120, { steps: 8 });
  await page.mouse.up();
  await page.screenshot({ path: `${SHOTS}/16-touch-layout.png` });
  await page.getByTestId('tle-done').click();
  const pos = (await page.evaluate(() => window.sfm.gameSettings())).touch.layout.positions.fire;
  expect(pos).toBeTruthy();
  // "Always": the on-screen controls show even with a mouse.
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('touch-controls')).toBeVisible();
  expect(errors).toEqual([]);
});
