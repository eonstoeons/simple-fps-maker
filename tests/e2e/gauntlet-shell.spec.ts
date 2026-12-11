/**
 * The player shell (title screen, pause menu, touch controls, score screen) and
 * exported games: keys, touches and saves that used to go wrong.
 */
import { expect, test, type CDPSession, type Page, type Request } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clickCell, collectErrors, newProject, openTab } from './helpers';

const escapeDown = (page: Page) => page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' })));

// ---------------------------------------------------------------- touch

/**
 * On a phone, a real touch (CDP) holds the move stick. Something hides the
 * on-screen controls (a cutscene, a story screen, the pause menu); the finger
 * is lifted while they are hidden; they come back without a tap. Nobody is
 * touching the screen now: the player must stand still.
 */
test.describe('touch', () => {
  test.use({ viewport: { width: 900, height: 500 }, hasTouch: true, isMobile: true });

  const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

  async function setup(page: Page, story: 'cutscene' | 'sequence' | null): Promise<CDPSession> {
    // These run first in the file: the browser's first game build (its graphics compiled from cold) is slow on a busy
    // machine, and once stalled past the test's time on "Building the level…". Time for that, not for anything checked.
    test.setTimeout(120_000);
    await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'on'));
    await page.goto('/');
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
    await page.evaluate(async (story) => {
      const sfm = window.sfm;
      await sfm.newProject('Touch', 'empty');
      sfm.createRoom(4, 4, 40, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      if (story === 'cutscene') {
        const cut = sfm.story.addCutscene('Pause a moment', [{ do: 'wait', seconds: 3 }], true);
        sfm.story.addEvent('Look', { enter: { x: 9, y: 4, w: 2, h: 10 } } as never, [{ do: 'cutscene', id: cut }]);
      }
      if (story === 'sequence') {
        const seq = sfm.story.addSequence('Flash', [{ title: 'A memory', seconds: 3 }], { advance: 'timed' });
        sfm.story.addEvent('Remember', { enter: { x: 9, y: 4, w: 2, h: 10 } } as never, [{ do: 'sequence', id: seq }]);
      }
    }, story);
    await expect(page.getByTestId('editor')).toBeVisible();
    expect(await page.evaluate(() => window.sfm.play.start(60_000))).toBe(true);
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    return page.context().newCDPSession(page);
  }

  /** Hold the move stick pushed forward with finger 1 (a real touch). */
  async function holdForward(cdp: CDPSession): Promise<void> {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 300, id: 1 }] });
    for (const y of [280, 250, 220]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y, id: 1 }] });
  }

  const lift = (cdp: CDPSession) => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  async function drift(page: Page): Promise<number> {
    const a = (await state(page)).x;
    await page.waitForTimeout(800);
    return (await state(page)).x - a;
  }

  test('walking into a cutscene, lifting the finger during it: the player stands still afterwards', async ({ page }) => {
    const errors = collectErrors(page);
    const cdp = await setup(page, 'cutscene');
    await holdForward(cdp);
    await expect(page.getByTestId('cutscene')).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('touch-controls')).toHaveCount(0);
    await lift(cdp);
    await expect(page.getByTestId('cutscene'), 'the finger lifted during the cutscene').toBeVisible({ timeout: 100 });
    await expect(page.getByTestId('cutscene')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    expect(await drift(page), 'player walks with no finger on the screen').toBeLessThan(0.05);
    expect(errors).toEqual([]);
  });

  test('a timed story screen from an event, finger lifted during it: the player stands still afterwards', async ({ page }) => {
    const errors = collectErrors(page);
    const cdp = await setup(page, 'sequence');
    await holdForward(cdp);
    await expect(page.getByTestId('story-sequence')).toBeVisible({ timeout: 5000 });
    await lift(cdp);
    await expect(page.getByTestId('story-sequence'), 'the finger lifted during the story screen').toBeVisible({ timeout: 100 });
    await expect(page.getByTestId('story-sequence')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    expect(await drift(page), 'player walks with no finger on the screen').toBeLessThan(0.05);
    expect(errors).toEqual([]);
  });

  test('Android Back (an Escape keydown only) pauses and resumes mid-press: the player stands still afterwards', async ({ page }) => {
    const errors = collectErrors(page);
    const cdp = await setup(page, null);
    await holdForward(cdp);
    await page.waitForTimeout(200);
    expect((await state(page)).x, 'the stick walks the player').toBeGreaterThan(6.6);
    await escapeDown(page);
    await expect(page.getByTestId('play-menu')).toBeVisible();
    await lift(cdp);
    await escapeDown(page);
    await expect(page.getByTestId('play-menu')).toHaveCount(0);
    expect(await drift(page), 'player walks with no finger on the screen').toBeLessThan(0.05);
    expect(errors).toEqual([]);
  });

  test('Back/Esc with "Move and size the on-screen controls" open from the pause menu closes it; the game stays paused', async ({ page }) => {
    const errors = collectErrors(page);
    await setup(page, null);
    await page.getByTestId('touch-pause').dispatchEvent('pointerdown');
    await expect(page.getByTestId('play-menu')).toBeVisible();
    await page.getByTestId('play-touch-layout').click();
    await expect(page.getByTestId('touch-layout-editor')).toBeVisible();
    await escapeDown(page);
    await expect(page.getByTestId('touch-layout-editor')).toHaveCount(0);
    await expect(page.getByTestId('play-menu')).toBeVisible();
    expect((await state(page)).paused).toBe(true);
    // And Esc again closes the menu as usual.
    await escapeDown(page);
    await expect(page.getByTestId('play-menu')).toHaveCount(0);
    expect((await state(page)).paused).toBe(false);
    expect(errors).toEqual([]);
  });

  test('title screen: "Move and size the on-screen controls" keeps Done in view, and Back/Esc closes it, then the options', async ({ page }) => {
    const errors = collectErrors(page);
    await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'on'));
    await page.goto('/');
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Title Touch', 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(16, 8, 'exit');
    });
    await expect(page.getByTestId('editor')).toBeVisible();
    expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
    await page.getByTestId('title-options').click();
    await page.getByTestId('play-touch-layout').click();
    await expect(page.getByTestId('touch-layout-editor')).toBeVisible();
    await expect(page.getByTestId('tle-done'), 'Done is on the screen without scrolling').toBeInViewport({ ratio: 1 });
    // Android's Back button: an Escape keydown at window.
    await escapeDown(page);
    await expect(page.getByTestId('touch-layout-editor')).toHaveCount(0);
    await expect(page.getByTestId('title-options-panel')).toBeVisible();
    await escapeDown(page);
    await expect(page.getByTestId('title-options-panel')).toHaveCount(0);
    expect(await page.evaluate(() => window.sfm.shell.screen())).toBe('title');
    expect(errors).toEqual([]);
  });
});

/**
 * An over-the-action conversation (the game goes on) when the game is paused: it waits out of sight, the pause menu is
 * on top with no button covered, and on resume the conversation is back on the same line.
 */
async function pausedOverTalk(page: Page, phone: boolean): Promise<void> {
  const errors = collectErrors(page);
  if (phone) await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'on'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const talk = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Over Talk', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    const talk = sfm.addDialogue('Radio', { pause: false });
    sfm.addLine(talk, 'This line goes on while you play, so it stays on the screen for a good few seconds before the next one comes.', {
      voiced: false,
    });
    sfm.addLine(talk, 'The next line.', { voiced: false });
    return talk;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  expect(await page.evaluate((id) => window.sfm.play.talk(id), talk)).toBe(true);
  const box = page.getByTestId('dialogue');
  await expect(box).toHaveClass(/\bover\b/);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes');
  const said = (await page.getByTestId('dialogue-text').textContent())!;

  // Paused: the menu is on top, the conversation out of sight, and nothing over any menu button.
  if (phone) await page.getByTestId('touch-pause').tap();
  else await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await expect(box).toBeHidden();
  const covered = await page.evaluate(() => {
    const out: string[] = [];
    for (const b of document.querySelectorAll<HTMLElement>('[data-testid="play-menu"] button')) {
      b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !b.contains(hit)) out.push(`${b.textContent?.trim()} (under ${hit ? hit.className || hit.tagName : 'nothing'})`);
    }
    return out;
  });
  expect(covered, 'pause menu buttons with something over them').toEqual([]);

  // Resumed: the conversation is back as it was, on the same line.
  if (phone) await page.getByTestId('play-resume').tap();
  else await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await expect(box).toBeVisible();
  await expect(page.getByTestId('dialogue-text')).toHaveText(said);
  expect(errors).toEqual([]);
}

test('desktop: paused during an over-the-action conversation, the pause menu is on top; the conversation comes back as it was', async ({ page }) => {
  await pausedOverTalk(page, false);
});

/**
 * A conversation that stops the game and can't be skipped, at a question: no way into the pause menu, the inventory or
 * the map under it (no pause button; not the I, J or M keys; not the controller's Start or Select; not the window
 * losing focus). Answered, the pause button is back and pauses.
 */
async function noPauseInTalk(page: Page, phone: boolean): Promise<void> {
  const errors = collectErrors(page);
  if (phone) await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'on'));
  else await fakePad(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const talk = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Talk Holds', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    const t = sfm.addDialogue('Question', { skippable: false });
    const ask = sfm.addLine(t, 'Which way?', { voiced: false });
    sfm.addChoice(t, ask, 'Left', { set: { went_left: true } });
    sfm.addChoice(t, ask, 'Right', { set: { went_right: true } });
    return t;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const pauseButton = page.getByTestId(phone ? 'touch-pause' : 'play-pause');
  await expect(pauseButton).toBeVisible();
  expect(await page.evaluate((id) => window.sfm.play.talk(id), talk)).toBe(true);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes');
  const nothingOpen = async (after: string) => {
    await page.waitForTimeout(250);
    for (const id of ['play-menu', 'play-inventory', 'journal']) await expect(page.getByTestId(id), `${id} after ${after}`).toHaveCount(0);
    await expect(page.locator('.automap'), `the map after ${after}`).toHaveCount(0);
    await expect(page.getByTestId('dialogue'), `the conversation after ${after}`).toBeVisible();
  };

  await expect(pauseButton, 'the pause button while the conversation waits for an answer').toBeHidden();
  for (const key of ['KeyI', 'KeyJ', 'KeyM']) {
    await page.keyboard.press(key);
    await nothingOpen(key);
  }
  if (!phone) {
    await tap(page, 9);
    await nothingOpen('the controller’s Start');
    await tap(page, 8);
    await nothingOpen('the controller’s Select');
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'));
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('pointerlockchange'));
    });
    await nothingOpen('the window losing focus');
  }

  // Answered: the pause button is back, and the game pauses again (on a computer the answer's click took back
  // mouse-look, so Esc, which leaves it).
  if (phone) await page.getByTestId('dialogue-choice-1').tap();
  else await page.getByTestId('dialogue-choice-1').click();
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  expect((await page.evaluate(() => window.sfm.play.state()!)).story.flags).toContain('went_right');
  await expect(pauseButton).toBeVisible();
  if (phone) await pauseButton.tap();
  else await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  expect(errors).toEqual([]);
}

test('desktop: a conversation that stops the game and can’t be skipped can’t be paused under (button, keys, controller, focus lost)', async ({ page }) => {
  await noPauseInTalk(page, false);
});

test('in a cutscene, the mouse stays free while something on screen wants it: the question after Skip, and Skip after a document closed with a click', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Free Mouse', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    const ask = sfm.addDialogue('Ask', { skippable: false });
    const q = sfm.addLine(ask, 'Will you help us?', { voiced: false });
    sfm.addChoice(ask, q, 'Yes', { set: { helps: true } });
    sfm.addChoice(ask, q, 'No', { set: { refused: true } });
    const meet = sfm.story.addCutscene(
      'Meet',
      [
        { do: 'dialogue', id: ask },
        { do: 'wait', seconds: 30 },
      ],
      true,
    );
    sfm.story.addEvent('Meet', { enter: { x: 10, y: 4, w: 1, h: 10 } } as never, [{ do: 'cutscene', id: meet }]);
    const doc = sfm.story.addDocument('Note', { title: 'A note', text: 'Read me.' });
    const read = sfm.story.addCutscene(
      'Read',
      [
        { do: 'document', id: doc },
        { do: 'wait', seconds: 30 },
      ],
      true,
    );
    sfm.story.addEvent('Read', { enter: { x: 14, y: 4, w: 1, h: 10 } } as never, [{ do: 'cutscene', id: read }]);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const locked = () => page.evaluate(() => document.pointerLockElement !== null);
  /** A real mouse click in the middle of it (lands on whatever is on top there). */
  const clickMiddle = async (id: string) => {
    const b = (await page.getByTestId(id).boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  };
  const walkTo = (x: number) =>
    page.evaluate((x) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(x, 8.5);
      p.simulate({}, 0.2);
      p.holdTime(false);
    }, x);

  // The cutscene's Skip while its question is up: the question stays, the mouse stays free, a click answers it.
  await walkTo(10.5);
  await expect(page.getByTestId('dialogue-choice-0')).toBeVisible();
  await clickMiddle('cutscene-skip');
  await page.waitForTimeout(300);
  await expect(page.getByTestId('dialogue-choice-0')).toBeVisible();
  expect(await locked(), 'the mouse taken for looking round, with the question still to answer').toBe(false);
  await clickMiddle('dialogue-choice-0');
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  expect((await page.evaluate(() => window.sfm.play.state()!)).story.flags).toContain('helps');

  // A document a cutscene opened, closed with a click: the cutscene goes on, the mouse stays free for its Skip.
  await walkTo(14.5);
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await clickMiddle('doc-close');
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('cutscene')).toBeVisible();
  expect(await locked(), 'the mouse taken for looking round, with the cutscene still on').toBe(false);
  await clickMiddle('cutscene-skip');
  await expect(page.getByTestId('cutscene')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/**
 * The map is open when a conversation that stops the game starts: the map closes, rather than staying (dimmed) behind
 * the question with M, Tab and a tap unable to close it. Answered, the map opens again.
 */
async function mapClosesForTalk(page: Page, phone: boolean): Promise<void> {
  const errors = collectErrors(page);
  await page.addInitScript((on) => localStorage.setItem('sfm.play.touch', on), phone ? 'on' : 'off');
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const talk = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Map Talk', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    const t = sfm.addDialogue('Question', { skippable: false });
    const ask = sfm.addLine(t, 'Which way?', { voiced: false });
    sfm.addChoice(t, ask, 'Left', { set: { went_left: true } });
    sfm.addChoice(t, ask, 'Right', { set: { went_right: true } });
    return t;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const map = page.getByTestId('automap');
  const openMap = async () => {
    if (phone) {
      await page.getByTestId('touch-pause').tap();
      await page.getByTestId('play-map').tap();
    } else await page.keyboard.press('KeyM');
    await expect(map).toBeVisible();
  };
  await openMap();

  expect(await page.evaluate((id) => window.sfm.play.talk(id), talk)).toBe(true);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes');
  await expect(map, 'the map behind the question').toHaveCount(0);
  for (const key of ['KeyM', 'Tab']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(250);
    await expect(map, `the map after ${key}, with the question up`).toHaveCount(0);
    await expect(page.getByTestId('dialogue-choice-1')).toBeVisible();
  }

  if (phone) await page.getByTestId('dialogue-choice-1').tap();
  else await page.getByTestId('dialogue-choice-1').click();
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  expect((await page.evaluate(() => window.sfm.play.state()!)).story.flags).toContain('went_right');
  await openMap();
  expect(errors).toEqual([]);
}

test('desktop: the map open when a conversation that stops the game starts closes; answered, M opens it again', async ({ page }) => {
  await mapClosesForTalk(page, false);
});

test.describe('small phone, 640×360', () => {
  test.use({ viewport: { width: 640, height: 360 }, hasTouch: true, isMobile: true });

  test('a cutscene’s question in large text never covers the cutscene’s Skip button', async ({ page }) => {
    const errors = collectErrors(page);
    await page.addInitScript(() => {
      localStorage.setItem('sfm.play.touch', 'on');
      localStorage.setItem('sfm.play.text', JSON.stringify({ subtitles: true, size: 'large' }));
    });
    await page.goto('/');
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Radio Call', 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      const call = sfm.addDialogue('Radio', { pause: false });
      const q = sfm.addLine(call, 'Control here. Do you read me? Answer when you can, we are waiting for your report on the mill, the valley and the bridge.', {
        voiced: false,
      });
      sfm.addChoice(call, q, 'Loud and clear, Control.', { set: { clear: true } });
      sfm.addChoice(call, q, 'Say again, you are breaking up.', { set: { again: true } });
      sfm.addChoice(call, q, 'Not now.', { set: { later: true } });
      const cut = sfm.story.addCutscene(
        'Call',
        [
          { do: 'dialogue', id: call },
          { do: 'wait', seconds: 30 },
        ],
        true,
      );
      sfm.story.addEvent('Start', { kind: 'start' } as never, [{ do: 'cutscene', id: cut }]);
    });
    await expect(page.getByTestId('editor')).toBeVisible();
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('dialogue-choice-2')).toBeVisible();
    await expect(page.getByTestId('dialogue')).toHaveClass(/\bsize-large\b/);
    const onTop = await page.evaluate(() => {
      const b = document.querySelector<HTMLElement>('[data-testid="cutscene-skip"]')!;
      const r = b.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return at && b.contains(at) ? 'Skip' : ((at as HTMLElement | null)?.className ?? 'nothing');
    });
    expect(onTop, 'what is on top of the cutscene’s Skip button').toBe('Skip');
    await page.getByTestId('cutscene-skip').tap();
    await page.getByTestId('dialogue-choice-0').tap();
    await expect(page.getByTestId('dialogue')).toHaveCount(0);
    expect((await page.evaluate(() => window.sfm.play.state()!)).story.flags).toContain('clear');
    expect(errors).toEqual([]);
  });
});

test.describe('phone, 844×390', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('paused during an over-the-action conversation, the pause menu is on top; the conversation comes back as it was', async ({ page }) => {
    await pausedOverTalk(page, true);
  });

  test('a conversation that stops the game and can’t be skipped can’t be paused under (no touch pause button, no I, J or M)', async ({ page }) => {
    await noPauseInTalk(page, true);
  });

  test('the map open (from the pause menu) when a conversation that stops the game starts closes; answered, it opens again', async ({ page }) => {
    await mapClosesForTalk(page, true);
  });

  test('the death screen’s "Load your save" takes a tap: back where the game was saved, with that health', async ({ page }) => {
    const errors = collectErrors(page);
    await quickKeysProject(page, 'on');
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
    await page.getByTestId('touch-pause').tap();
    await page.getByTestId('play-quicksave').tap();
    await expect(page.getByTestId('play-quickload')).toBeEnabled();
    await page.getByTestId('play-resume').tap();
    await deathLoad(page, () => page.getByTestId('play-dead-load').tap());
    expect(errors).toEqual([]);
  });

  test('a conversation that can’t be skipped: Esc, P and Back (at window, at the focus) open no pause menu under it; the game plays on after', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'on'));
    await page.goto('/');
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
    const talk = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Phone Talk', 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      const talk = sfm.addDialogue('Talk', { skippable: false });
      sfm.addLine(talk, 'Listen to me.', { voiced: false });
      const ask = sfm.addLine(talk, 'Left or right?', { voiced: false });
      sfm.addChoice(talk, ask, 'Left', { set: { went_left: true } });
      sfm.addChoice(talk, ask, 'Right', { set: { went_right: true } });
      return talk;
    });
    await expect(page.getByTestId('editor')).toBeVisible();
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    expect(await page.evaluate((id) => window.sfm.play.talk(id), talk)).toBe(true);
    /** Android's Back: Escape down and up, at window (the .apk) or at the focused element (the Android Studio project). */
    const back = (at: 'window' | 'focus') =>
      page.evaluate((at) => {
        const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true, cancelable: true };
        const t: EventTarget = at === 'window' ? window : (document.activeElement ?? document.body);
        t.dispatchEvent(new KeyboardEvent('keydown', o));
        t.dispatchEvent(new KeyboardEvent('keyup', o));
      }, at);
    const noMenu = async (after: string) => {
      await page.waitForTimeout(200);
      await expect(page.getByTestId('play-menu'), `the pause menu after ${after}`).toHaveCount(0);
      expect((await page.evaluate(() => window.sfm.play.state()!)).paused, `paused after ${after}`).toBe(false);
      await expect(page.getByTestId('dialogue'), `the conversation after ${after}`).toBeVisible();
    };
    const tryAll = async (where: string) => {
      await page.keyboard.press('Escape');
      await noMenu(`Esc on ${where}`);
      await page.keyboard.press('KeyP');
      await noMenu(`P on ${where}`);
      await back('window');
      await noMenu(`Back (at window) on ${where}`);
      await back('focus');
      await noMenu(`Back (at the focus) on ${where}`);
    };

    // A line.
    await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes');
    await tryAll('a line');
    await expect(page.getByTestId('dialogue-text')).toContainText('Listen to me.');
    // The question, with an answer focused (as after touching it).
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('dialogue-text')).toContainText('Left or right?');
    await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes');
    await page.getByTestId('dialogue-choice-0').focus();
    await tryAll('a question');
    // Answered: the conversation ends and the game plays on.
    await page.getByTestId('dialogue-choice-1').tap();
    await expect(page.getByTestId('dialogue')).toHaveCount(0);
    expect((await page.evaluate(() => window.sfm.play.state()!)).story.flags).toContain('went_right');
    await expect(page.getByTestId('play-menu')).toHaveCount(0);
    const frames = await page.evaluate(() => window.sfm.play.state()!.frames);
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.frames)).toBeGreaterThan(frames);
    expect((await page.evaluate(() => window.sfm.play.state()!)).paused).toBe(false);
    expect(errors).toEqual([]);
  });
});

// ---------------------------------------------------------------- keys

async function arena(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Keys', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('the last map’s score screen: Enter does what its main button (Continue) does, not play the map again', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-new').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const finished = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(16.5, 8.5);
    return p.simulate({}, 0.3).finished;
  });
  expect(finished).toBe(true);
  await expect(page.getByTestId('play-done')).toContainText('You finished the game!');
  await expect(page.getByTestId('play-from-start')).toContainText('Continue');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('the-end')).toBeVisible();
  const after = await page.evaluate(() => ({ screen: window.sfm.shell.screen(), finished: window.sfm.play.state()?.finished, x: window.sfm.play.state()?.x }));
  expect(after, 'after Enter on the final score screen').toEqual({ screen: 'the-end', finished: undefined, x: undefined });
  expect(errors).toEqual([]);
});

test('pause menu: after flipping a switch in it, Esc still closes the menu', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu'), 'Esc closes it').toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  // Turn head bob off by clicking its switch: the switch now has the focus.
  await page.locator('label.play-option', { has: page.getByTestId('play-bob') }).click();
  expect(await page.getByTestId('play-bob').isChecked()).toBe(false);
  const focused = await page.evaluate(() => document.activeElement?.tagName);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu'), `Esc ignored while focus is on an ${focused}`).toHaveCount(0, { timeout: 2000 });
  expect(errors).toEqual([]);
});

test('title screen: Enter on a focused button (Options) presses that button, not Start', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-options').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title-options-panel')).toBeVisible({ timeout: 2000 });
  expect(await page.evaluate(() => window.sfm.shell.screen()), 'screen after Enter on the focused Options button').toBe('title');
  // Enter with nothing focused still starts the game.
  await page.getByTestId('title-options-done').click();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.sfm.shell.screen())).toBe('play');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- controller

/** A fake controller (standard layout) the page reads through navigator.getGamepads. */
async function fakePad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // SH-32: these tests were written before the "Controller detected" box (e281366), which pauses the game until it is
    // answered; they test what the controller does, so the box is off, as in the other controller specs.
    localStorage.setItem('sfm.padPrompt', 'off');
    const pad = {
      id: 'Test Controller (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
    localStorage.setItem('sfm.play.touch', 'off');
  });
}

const PAD = { a: 0, b: 1, down: 13 } as const;

/** Press and let go of a controller button. */
async function tap(page: Page, button: number): Promise<void> {
  const set = (on: boolean) =>
    page.evaluate(
      ([b, on]) => ((window as unknown as { __pad: { buttons: unknown[] } }).__pad.buttons[b as number] = { pressed: on, touched: on, value: on ? 1 : 0 }),
      [button, on] as const,
    );
  await set(true);
  await page.waitForTimeout(200);
  await set(false);
  await page.waitForTimeout(250);
}

test('controller only: every screen that waits takes A and B, one press doing one thing, and the pause menu never opens', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fakePad(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Pad', 'empty');
    sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(22, 8, 'exit');
    const doc = sfm.story.addDocument('Note', { title: 'A note', text: 'Read me.' });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
    const slides = sfm.story.addSequence('Memory', [{ title: 'Slide one' }, { title: 'Slide two' }], { skippable: false });
    sfm.story.addEvent('Remember', { enter: { x: 10, y: 4, w: 1, h: 10 } } as never, [{ do: 'sequence', id: slides }]);
    const skippable = sfm.story.addSequence('Flash', [{ title: 'Skip me' }, { title: 'Never seen' }], { skippable: true });
    sfm.story.addEvent('Flash', { enter: { x: 13, y: 4, w: 1, h: 10 } } as never, [{ do: 'sequence', id: skippable }]);
    const cut = sfm.story.addCutscene('Look', [{ do: 'wait', seconds: 30 }], true);
    sfm.story.addEvent('Look', { enter: { x: 16, y: 4, w: 1, h: 10 } } as never, [{ do: 'cutscene', id: cut }]);
    const talk = sfm.addDialogue('Talk', { skippable: false });
    sfm.addLine(talk, 'First line.', { voiced: false });
    const ask = sfm.addLine(talk, 'Left or right?', { voiced: false });
    sfm.addChoice(talk, ask, 'Left', { set: { went_left: true } });
    sfm.addChoice(talk, ask, 'Right', { set: { went_right: true } });
    const chat = sfm.addDialogue('Chat', { skippable: true });
    sfm.addLine(chat, 'Skip this.', { voiced: false });
    sfm.addLine(chat, 'And this.', { voiced: false });
    return { talk, chat };
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const menuShut = async (after: string) => {
    await expect(page.getByTestId('play-menu'), `the pause menu after ${after}`).toHaveCount(0);
    expect((await page.evaluate(() => window.sfm.play.state()!)).paused, `paused after ${after}`).toBe(false);
  };
  const walkTo = (x: number) =>
    page.evaluate((x) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(x, 8.5);
      p.simulate({}, 0.2);
    }, x);
  const readDoc = () =>
    page.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(8.5, 6.5);
      p.face(270);
      p.use(0.1);
    });
  /** The dialogue line is all on screen (the first press of A would only show the rest of it). */
  const lineShown = (text: string) =>
    expect(page.getByTestId('dialogue-text'))
      .toHaveAttribute('data-full', 'yes')
      .then(() => expect(page.getByTestId('dialogue-text')).toContainText(text));

  // A document: B closes it; opened again, A closes it.
  await readDoc();
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await tap(page, PAD.b);
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await menuShut('B on a document');
  await readDoc();
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await tap(page, PAD.a);
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await menuShut('A on a document');

  // Story slides: each A goes on one slide; B does nothing on a screen that cannot be skipped.
  await walkTo(10.5);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Slide one');
  await tap(page, PAD.b);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Slide one');
  await menuShut('B on a story screen that cannot be skipped');
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Slide two');
  await menuShut('A on a story slide');
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await menuShut('A on the last story slide');
  // A story screen that can be skipped: B skips all of it.
  await walkTo(13.5);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Skip me');
  await tap(page, PAD.b);
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await menuShut('B on a story screen that can be skipped');

  // A conversation: A goes on one line a press; the D-pad picks an answer, A takes it.
  expect(await page.evaluate((id) => window.sfm.play.talk(id), ids.talk)).toBe(true);
  await lineShown('First line.');
  await tap(page, PAD.a);
  await lineShown('Left or right?');
  await menuShut('A on a conversation line');
  await tap(page, PAD.down);
  await expect(page.getByTestId('dialogue-choice-1')).toHaveClass(/\bon\b/);
  await tap(page, PAD.a);
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  expect((await page.evaluate(() => window.sfm.play.state()!)).story.flags).toContain('went_right');
  await menuShut('A on an answer');
  // A conversation that can be skipped: B ends it.
  expect(await page.evaluate((id) => window.sfm.play.talk(id), ids.chat)).toBe(true);
  await lineShown('Skip this.');
  await tap(page, PAD.b);
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  await menuShut('B on a conversation that can be skipped');

  // A cutscene: A skips it.
  await walkTo(16.5);
  await expect(page.getByTestId('cutscene')).toBeVisible();
  await tap(page, PAD.a);
  await expect(page.getByTestId('cutscene')).toHaveCount(0);
  await menuShut('A in a cutscene');

  // Dead: A starts again.
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead')).toBeVisible();
  await tap(page, PAD.a);
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
  expect((await page.evaluate(() => window.sfm.play.state()!)).dead).toBe(false);
  await menuShut('A on the death screen');

  // The score screen: A presses its main button (a playtest: play from the start).
  await walkTo(22.5);
  await expect(page.getByTestId('play-done')).toBeVisible();
  await tap(page, PAD.a);
  await expect(page.getByTestId('play-done')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.finished)).toBe(false);
  await menuShut('A on the score screen');
  expect(errors).toEqual([]);
});

test('controller only: a document, story screen or conversation a cutscene opens takes A and B, even in a cutscene that can’t be skipped', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fakePad(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Pad Scenes', 'empty');
    sfm.createRoom(4, 4, 26, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(24, 8, 'exit');
    const doc = sfm.story.addDocument('Note', { title: 'A note', text: 'Read me.' });
    const seq = sfm.story.addSequence('Memory', [{ title: 'Slide one' }, { title: 'Slide two' }], { skippable: false });
    const talk = sfm.addDialogue('Talk', { skippable: false });
    sfm.addLine(talk, 'First line.', { voiced: false });
    sfm.addLine(talk, 'Second line.', { voiced: false });
    const chat = sfm.addDialogue('Chat', { skippable: false });
    sfm.addLine(chat, 'Line one.', { voiced: false });
    sfm.addLine(chat, 'Line two.', { voiced: false });
    const scene = (name: string, x: number, steps: Parameters<typeof sfm.story.addCutscene>[1], skippable: boolean) => {
      const cut = sfm.story.addCutscene(name, steps, skippable);
      sfm.story.addEvent(name, { enter: { x, y: 4, w: 1, h: 10 } } as never, [{ do: 'cutscene', id: cut }]);
    };
    const wait = { do: 'wait', seconds: 0.3 } as const;
    scene('Doc', 10, [{ do: 'document', id: doc }, wait], false);
    scene('Slides', 13, [{ do: 'sequence', id: seq }, wait], false);
    scene('Talk', 16, [{ do: 'dialogue', id: talk }, wait], false);
    scene(
      'Chat',
      19,
      [
        { do: 'dialogue', id: chat },
        { do: 'wait', seconds: 30 },
      ],
      true,
    );
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  /** Step into a cutscene's trigger, then let the game run (the screen it opens holds the game itself). */
  const walkTo = (x: number) =>
    page.evaluate((x) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(x, 8.5);
      p.simulate({}, 0.2);
      p.holdTime(false);
    }, x);
  /** The screen is done with: the game runs again, the cutscene's last wait ends, and no pause menu ever opened. */
  const sceneEnds = async (after: string) => {
    await page.evaluate(() => window.sfm.play.holdTime(false));
    await expect(page.getByTestId('cutscene'), `the cutscene after ${after}`).toHaveCount(0);
    await expect(page.getByTestId('play-menu'), `the pause menu after ${after}`).toHaveCount(0);
    expect((await page.evaluate(() => window.sfm.play.state()!)).paused, `paused after ${after}`).toBe(false);
  };
  const lineShown = (text: string) =>
    expect(page.getByTestId('dialogue-text'))
      .toHaveAttribute('data-full', 'yes')
      .then(() => expect(page.getByTestId('dialogue-text')).toContainText(text));

  // A document: A closes it.
  await walkTo(10.5);
  await expect(page.getByTestId('cutscene')).toBeVisible();
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await tap(page, PAD.a);
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await sceneEnds('A on a document in a cutscene');

  // Story slides: B does nothing (they can't be skipped); A goes on one slide a press.
  await walkTo(13.5);
  await expect(page.getByTestId('cutscene')).toBeVisible();
  await expect(page.getByTestId('story-slide-title')).toHaveText('Slide one');
  await tap(page, PAD.b);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Slide one');
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Slide two');
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await sceneEnds('A on story slides in a cutscene');

  // A conversation that stops the game: A goes on one line a press.
  await walkTo(16.5);
  await expect(page.getByTestId('cutscene')).toBeVisible();
  await lineShown('First line.');
  await tap(page, PAD.a);
  await lineShown('Second line.');
  await tap(page, PAD.a);
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  await sceneEnds('A on a conversation in a cutscene');

  // A cutscene that can be skipped, with a conversation: A goes on one line, as Enter does (it doesn't skip the cutscene).
  await walkTo(19.5);
  await expect(page.getByTestId('cutscene-skip')).toBeVisible();
  await lineShown('Line one.');
  await tap(page, PAD.a);
  await lineShown('Line two.');
  await expect(page.getByTestId('cutscene')).toBeVisible();
  await tap(page, PAD.a);
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  await expect(page.getByTestId('cutscene'), 'the cutscene goes on after its conversation').toBeVisible();
  // With no screen up, A skips the rest of it.
  await tap(page, PAD.a);
  await sceneEnds('A in a cutscene that can be skipped');
  expect(errors).toEqual([]);
});

test('controller only: A held from the score screen into the next map doesn’t also skip the next map’s first story slide', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fakePad(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Pad Maps', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
    const first = sfm.getLevel()!.id;
    sfm.addMap('empty', 'Second');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
    sfm.story.setMapStory({ intro: sfm.story.addSequence('Arrival', [{ title: 'One' }, { title: 'Two' }], { skippable: false }) });
    sfm.switchMap(first);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(16.5, 8.5);
    p.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-next')).toBeVisible();
  // One press of A, held down until the next map has started and shows its story screen, then let go.
  const setA = (on: boolean) =>
    page.evaluate((on) => {
      (window as unknown as { __pad: { buttons: unknown[] } }).__pad.buttons[0] = { pressed: on, touched: on, value: on ? 1 : 0 };
    }, on);
  await setA(true);
  await expect(page.getByTestId('play-done')).toHaveCount(0);
  await expect(page.getByTestId('story-slide-title')).toBeVisible();
  await page.waitForTimeout(500);
  await setA(false);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('story-slide-title'), 'the first slide, still').toHaveText('One');
  // The next press goes on.
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Two');
  expect(errors).toEqual([]);
});

test('a key held down is one press: in play, on a document, in a conversation, and Enter held from the score screen into the next map’s story', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const talk = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Held Keys', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
    const doc = sfm.story.addDocument('Letter', {
      title: 'A letter',
      pages: [
        { text: 'Page one.', image: null },
        { text: 'Page two.', image: null },
      ],
    });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
    const talk = sfm.addDialogue('Talk', { skippable: false });
    sfm.addLine(talk, 'First line.', { voiced: false });
    sfm.addLine(talk, 'Second line.', { voiced: false });
    const first = sfm.getLevel()!.id;
    sfm.addMap('empty', 'Second');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
    const intro = sfm.story.addSequence('Arrival', [{ title: 'One' }, { title: 'Two' }, { title: 'Three' }], { skippable: false });
    sfm.story.setMapStory({ intro });
    sfm.switchMap(first);
    return talk;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  /** The repeats a held key sends after its first press: keydowns marked repeat, at the focus, as the browser sends them. */
  const repeats = (code: string, n: number) =>
    page.evaluate(
      ([code, n]) => {
        for (let i = 0; i < n; i++)
          (document.activeElement ?? document.body).dispatchEvent(
            new KeyboardEvent('keydown', { code, key: code, repeat: true, bubbles: true, cancelable: true }),
          );
      },
      [code, n] as const,
    );

  // In play: Enter held opens the pause menu once (not open, shut, open… for each repeat).
  await page.keyboard.down('Enter');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await repeats('Enter', 5);
  await page.keyboard.up('Enter');
  await page.waitForTimeout(200);
  await expect(page.getByTestId('play-menu'), 'the pause menu, once open, with Enter held').toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);

  // A document opened with E held: the repeats of E (or Enter, or the arrow) neither close it nor turn its page.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 6.5);
    p.face(270);
    p.use(0.1);
  });
  await expect(page.getByTestId('doc-page')).toHaveText('1 / 2');
  await repeats('KeyE', 5);
  await repeats('Enter', 5);
  await repeats('ArrowRight', 5);
  await page.waitForTimeout(200);
  await expect(page.getByTestId('doc-page')).toHaveText('1 / 2');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);

  // A conversation: Enter held goes on one line, not through all of it.
  expect(await page.evaluate((id) => window.sfm.play.talk(id), talk)).toBe(true);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes');
  await repeats('Enter', 5);
  await page.waitForTimeout(200);
  await expect(page.getByTestId('dialogue-text')).toContainText('First line.');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dialogue-text')).toContainText('Second line.');
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dialogue')).toHaveCount(0);

  // The score screen: Enter held goes to the next map, whose story screen (it can't be skipped) stays on its first slide.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(16.5, 8.5);
    p.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-next')).toBeVisible();
  await page.keyboard.down('Enter');
  await expect(page.getByTestId('story-slide-title')).toHaveText('One');
  await repeats('Enter', 10);
  await page.keyboard.up('Enter');
  await page.waitForTimeout(200);
  await expect(page.getByTestId('story-slide-title'), 'the first slide, with Enter held').toHaveText('One');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('story-slide-title')).toHaveText('Two');
  expect(errors).toEqual([]);
});

test('Android Back on a document (Esc sent at window, as the app does) closes it and does not pause the game', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Back', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    const doc = sfm.story.addDocument('Note', { title: 'A note', text: 'Read me.' });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 6.5);
    p.face(270);
    p.use(0.1);
  });
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  // What the .apk app's MainActivity.onBackPressed sends (the Android Studio project's now sends it at the focus).
  await page.evaluate(() => {
    const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true };
    window.dispatchEvent(new KeyboardEvent('keydown', o));
    window.dispatchEvent(new KeyboardEvent('keyup', o));
  });
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  expect((await page.evaluate(() => window.sfm.play.state()!)).paused).toBe(false);
  // Back with nothing open still pauses.
  await escapeDown(page);
  await expect(page.getByTestId('play-menu')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Android Back (sent at window, as the .apk does) does one thing: a document read again or from the journal, story screens and conversations', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Back Twice', 'empty');
    sfm.createRoom(4, 4, 22, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    const doc = sfm.story.addDocument('Note', { title: 'A note', text: 'Read me.' });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
    const skip = sfm.story.addSequence('Flash', [{ title: 'Skip me' }, { title: 'Never seen' }], { skippable: true });
    sfm.story.addEvent('Flash', { enter: { x: 12, y: 4, w: 1, h: 10 } } as never, [{ do: 'sequence', id: skip }]);
    const keep = sfm.story.addSequence('Memory', [{ title: 'Slide one' }, { title: 'Slide two' }], { skippable: false });
    sfm.story.addEvent('Memory', { enter: { x: 15, y: 4, w: 1, h: 10 } } as never, [{ do: 'sequence', id: keep }]);
    const chat = sfm.addDialogue('Chat', { skippable: true });
    sfm.addLine(chat, 'Skip this.', { voiced: false });
    sfm.addLine(chat, 'And this.', { voiced: false });
    return { doc, chat };
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  /** What the .apk app's MainActivity.onBackPressed sends: Escape down and up, at window, not cancelable. */
  const appBack = () =>
    page.evaluate(() => {
      const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true };
      window.dispatchEvent(new KeyboardEvent('keydown', o));
      window.dispatchEvent(new KeyboardEvent('keyup', o));
    });
  const playing = async (after: string) => {
    await page.waitForTimeout(200);
    await expect(page.getByTestId('play-menu'), `the pause menu after ${after}`).toHaveCount(0);
    expect((await page.evaluate(() => window.sfm.play.state()!)).paused, `paused after ${after}`).toBe(false);
  };
  const readDoc = () =>
    page.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(8.5, 6.5);
      p.face(270);
      p.use(0.1);
    });
  const walkTo = (x: number) =>
    page.evaluate((x) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(x, 8.5);
      p.simulate({}, 0.2);
    }, x);

  // A document, then the same document read again (the journal doesn't change): Back closes it, and that's all.
  for (const time of ['first', 'again']) {
    await readDoc();
    await expect(page.getByTestId('doc-reader')).toBeVisible();
    await appBack();
    await expect(page.getByTestId('doc-reader')).toHaveCount(0);
    await playing(`Back on a document read ${time}`);
  }

  // A document opened from the journal: Back closes it, back to the journal; the game stays paused.
  await page.keyboard.press('Escape');
  await page.getByTestId('play-journal').click();
  await page.getByTestId(`journal-item-${ids.doc}`).click();
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await appBack();
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await page.waitForTimeout(200);
  await expect(page.getByTestId('journal'), 'the journal, after Back on a document opened from it').toBeVisible();
  expect((await page.evaluate(() => window.sfm.play.state()!)).paused).toBe(true);
  await page.getByTestId('journal-close').click();
  await page.getByTestId('play-resume').click();
  await playing('closing the journal');

  // A story screen that can be skipped: Back skips it, and that's all.
  await walkTo(12.5);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Skip me');
  await appBack();
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await playing('Back on a story screen that can be skipped');

  // A conversation that can be skipped: Back skips it, and that's all.
  expect(await page.evaluate((id) => window.sfm.play.talk(id), ids.chat)).toBe(true);
  await expect(page.getByTestId('dialogue-text')).toContainText('Skip this.');
  await appBack();
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  await playing('Back on a conversation that can be skipped');

  // A story screen that can't be skipped: Back (and Esc, and P) do nothing, rather than open a pause menu out of sight
  // behind it; when it ends, the game plays on.
  await walkTo(15.5);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Slide one');
  await appBack();
  await page.keyboard.press('Escape');
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(200);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Slide one');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('story-slide-title')).toHaveText('Slide two');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await playing('a story screen that can’t be skipped');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- focused buttons

test('a focused button takes Enter: Restart in the pause menu, "Play this map again" on the last score screen, Skip on a story screen, a page in a document', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await arena(page);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const doc = sfm.story.addDocument('Letter', {
      title: 'A letter',
      pages: [
        { text: 'Page one.', image: null },
        { text: 'Page two.', image: null },
      ],
    });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
    const seq = sfm.story.addSequence('Flash', [{ title: 'One' }, { title: 'Two' }, { title: 'Three' }], { skippable: true });
    sfm.story.addEvent('Flash', { enter: { x: 12, y: 4, w: 1, h: 10 } } as never, [{ do: 'sequence', id: seq }]);
  });
  // From the title screen, as players play (so the last map's main button is Continue, to "The end").
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-new').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const x = async () => (await page.evaluate(() => window.sfm.play.state()!)).x;
  const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(10.5, 8.5);
  });

  // The pause menu: plain Enter (nothing focused) resumes, as before.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await blur();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  expect(await x()).toBeCloseTo(10.5, 1);
  // Enter on a focused Restart restarts the map.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-restart').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await expect.poll(x, { message: 'back at the start after Restart' }).toBeLessThan(7);

  // A story screen: Enter on a focused Skip skips it all (not one slide).
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(12.5, 8.5);
    p.simulate({}, 0.2);
  });
  await expect(page.getByTestId('story-slide-title')).toHaveText('One');
  await page.getByTestId('story-skip').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);

  // A document: Enter on a focused "Next page" turns the page (the document stays open); plain Enter closes it.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 6.5);
    p.face(270);
    p.use(0.1);
  });
  await expect(page.getByTestId('doc-page')).toHaveText('1 / 2');
  await page.getByTestId('doc-next').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('doc-page')).toHaveText('2 / 2');
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await blur();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);

  // The last map's score screen: Enter on a focused "Play this map again" plays it again (not "The end").
  const finished = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(16.5, 8.5);
    return p.simulate({}, 0.3).finished;
  });
  expect(finished).toBe(true);
  await expect(page.getByTestId('play-from-start')).toContainText('Continue');
  await page.getByTestId('play-again').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('play-done')).toHaveCount(0);
  expect(await page.evaluate(() => window.sfm.shell.screen())).toBe('play');
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.finished)).toBe(false);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- a button left focused outside the player's menus

test('after clicking the editor’s Play, and after the pause menu with the mouse, Space jumps and Enter restarts after a death', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, 'Focus', 'starter-room');
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(1);

  const jumpsAndRestarts = async (when: string) => {
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.onGround), { message: `${when}: standing` }).toBe(true);
    // The highest the player's feet get in the 700 ms after Space.
    const highest = page.evaluate(
      () =>
        new Promise<number>((done) => {
          let top = 0;
          const t0 = performance.now();
          const look = () => {
            top = Math.max(top, window.sfm.play.state()!.z);
            if (performance.now() - t0 < 700) requestAnimationFrame(look);
            else done(top);
          };
          look();
        }),
    );
    await page.keyboard.press('Space');
    expect(await highest, `${when}: Space jumps`).toBeGreaterThan(0.5);
    expect(await page.evaluate(() => window.sfm.play.damage(500).dead)).toBe(true);
    await expect(page.getByTestId('play-dead')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('play-dead'), `${when}: Enter restarts`).toHaveCount(0);
    expect(await page.evaluate(() => window.sfm.play.state()!)).toMatchObject({ dead: false, health: 100 });
    await expect(page.getByTestId('play-menu'), `${when}: no pause menu`).toHaveCount(0);
  };

  await jumpsAndRestarts('just after clicking Play');
  // Focus back on the editor's Play button mid-game (a stray click or Tab): the keys are still the game's.
  await page.getByTestId('play-button').focus();
  await expect(page.getByTestId('play-button')).toBeFocused();
  await jumpsAndRestarts('with the editor’s Play button focused');

  // The pause menu with the mouse: the pause button, then Resume.
  await page.getByTestId('play-pause').click();
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-resume').click();
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await jumpsAndRestarts('after the pause menu with the mouse');

  // A button clicked in the pause menu keeps the focus; Esc back to play lets go of it.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-controls-standard').click();
  await expect(page.getByTestId('play-controls-standard')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await jumpsAndRestarts('after clicking a button in the pause menu');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- exporting from the served app

test('export from the served app: the app is fetched once, past the browser cache, and two exports in a row both work', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const fetched: Request[] = [];
  page.on('request', (r) => {
    if (r.resourceType() === 'fetch' && /\/assets\/[^/]+\.js$/.test(new URL(r.url()).pathname)) fetched.push(r);
  });
  await arena(page);
  // The dialog's size estimate and both exports share one copy of the app.
  const first = await exportHtml(page, 'Twice', null);
  const second = await exportHtml(page, 'Twice', null);
  for (const file of [first, second]) {
    const text = readFileSync(file, 'utf8');
    expect(text.length).toBeGreaterThan(1_000_000);
    expect(text).toContain('id="sfm-game"');
  }
  expect(fetched.length, 'times the app script was fetched').toBe(1);
  const headers = await fetched[0].allHeaders();
  expect(headers['cache-control'], 'the fetch skips the browser cache').toBe('no-cache');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- exported games

/**
 * A web-page export opened from disk with no network. Creator text full of
 * HTML must show as text and run nothing; the game must start, go to the next
 * map, and offer Continue.
 */
const BAD = `"><img src=x onerror="window.__pwned=1"></title><script>window.__pwned=2</script>'&amp;`;
/** The title field takes 80 characters. */
const BAD_TITLE = `</title><script>window.__pwned=3</script>"'&amp;<img src=x onerror=alert(1)>`;
/** The second map's name: a map's name takes up to 80 letters (the hostile part still in it). */
const MAP_TWO = `Map two ${BAD}`.slice(0, 80);

async function exportHtml(page: Page, title: string, target: string | null, description = ''): Promise<string> {
  const out = test.info().outputPath('exports');
  mkdirSync(out, { recursive: true });
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-title').fill(title);
  await page.getByTestId('export-title').blur();
  if (description) {
    await page.getByTestId('export-description').fill(description);
    await page.getByTestId('export-description').blur();
  }
  if (target) await page.getByTestId('export-target').selectOption(target);
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = resolve(out, `${Date.now()}.html`);
  await download.saveAs(file);
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  await page.keyboard.press('Escape');
  return file;
}

async function makeGame(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (bad) => {
    const sfm = window.sfm;
    await sfm.newProject('Export Shell', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
    // A document's or story screen's name takes up to 80 letters (the hostile part still in it).
    const name = bad.slice(0, 79);
    const doc = sfm.story.addDocument(name, { title: bad, text: `# ${bad}\n\n**${bad}**`, author: bad });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
    const intro = sfm.story.addSequence(name, [{ title: bad, text: bad, subtext: bad }]);
    sfm.story.setMapStory({ intro });
    sfm.addMap('empty', `Map two ${bad}`.slice(0, 80));
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
  }, BAD);
  await expect(page.getByTestId('editor')).toBeVisible();
}

const pos = (game: Page) => game.evaluate(() => window.sfm.shell.position());

test('export: creator text stays text; home-screen tags; play, next map, Continue after reopening, and Enter on the focused Continue', async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await makeGame(page);
  const file = await exportHtml(page, BAD_TITLE, null, `Desc ${BAD}`);
  // The page head: the title and description are escaped, and the home-screen app tags are there.
  const text = readFileSync(file, 'utf8');
  const head = text.slice(0, text.search(/<script type="module"/));
  expect(head).not.toContain('<img src=x');
  expect(head).not.toContain('<script>window.__pwned');
  expect(head).toContain('<title>&lt;/title&gt;&lt;script&gt;');
  expect(head, 'home-screen app tags in the exported page').toContain('<meta name="apple-mobile-web-app-capable" content="yes" />');
  expect(head).toContain('<meta name="mobile-web-app-capable" content="yes" />');

  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-name')).toHaveText(BAD_TITLE);
  await expect(game.getByTestId('title-screen')).toContainText(`Desc ${BAD}`);
  expect(await game.title()).toBe(BAD_TITLE);
  await game.getByTestId('title-new').click();
  await expect(game.getByTestId('story-slide-title')).toHaveText(BAD);
  await game.getByTestId('story-next').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  // Read the document.
  await game.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 6.5);
    p.face(270);
    p.use(0.1);
  });
  await expect(game.getByTestId('doc-title')).toHaveText(BAD);
  await game.getByTestId('doc-close').click();
  // To the exit: next map.
  await game.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(16.5, 8.5);
    p.simulate({}, 0.3);
  });
  await expect(game.getByTestId('play-next')).toContainText(MAP_TWO);
  await game.getByTestId('play-next').click();
  await expect.poll(() => pos(game)).toMatchObject({ episode: 0, level: 1 });
  await expect(game.locator('.play-map')).toHaveText(MAP_TWO);
  // Quit to the title screen: Continue offers map two.
  await game.keyboard.press('Escape');
  await game.getByTestId('play-exit').click();
  await expect(game.getByTestId('title-continue')).toContainText(MAP_TWO);
  // Opened again later: still there.
  await game.reload();
  await expect(game.getByTestId('title-continue')).toContainText(MAP_TWO);
  expect(await game.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(gameErrors).toEqual([]);
  // A keyboard player: Tab to Continue, press Enter. It continues; the save is not overwritten by a new game.
  await game.getByTestId('title-continue').focus();
  await game.keyboard.press('Enter');
  await expect.poll(() => game.evaluate(() => window.sfm.shell.screen())).toBe('play');
  const save = await game.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('sfm.save.'))
      .map((k) => localStorage.getItem(k))
      .join(),
  );
  expect({ at: await pos(game), save }, 'where Enter on the focused Continue button took the player, and the save now').toMatchObject({
    at: { episode: 0, level: 1 },
    save: expect.stringContaining('"level":1'),
  });
  expect(errors).toEqual([]);
  await ctx.close();
});

test('export of one map: the title screen offers Continue after quitting', async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await makeGame(page);
  const second = await page.evaluate(() => window.sfm.getProject()!.levels[1].id);
  const file = await exportHtml(page, 'One Map Game', `map:${second}`);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await game.keyboard.press('Escape');
  await game.getByTestId('play-exit').click();
  await expect(game.getByTestId('title-screen')).toBeVisible();
  const saved = await game.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('sfm.save.'))
      .map((k) => localStorage.getItem(k)),
  );
  expect(saved.join(), 'a save was written').toContain(`map:${second}`);
  await expect(game.getByTestId('title-continue'), 'Continue on the title screen').toBeVisible({ timeout: 2000 });
  await expect(game.getByTestId('title-continue')).toContainText(MAP_TWO);
  expect(gameErrors).toEqual([]);
  await ctx.close();
});

/**
 * The real F5 and F9 keys in play: F5 saves (and says so); moved and hurt after it, F9 brings back where the player
 * was and their health; killed, the death screen offers "Load your save", and F9 there loads it.
 */
async function quickKeys(game: Page): Promise<void> {
  const st = () => game.evaluate(() => window.sfm.play.state()!);
  const message = game.getByTestId('play-message');
  await game.keyboard.press('F5');
  await expect(message, 'after F5').toContainText('Game saved');
  const saved = await st();
  expect(saved.health).toBeGreaterThan(50);

  await game.evaluate(() => {
    window.sfm.play.teleport(15, 9);
    window.sfm.play.setCondition(30);
  });
  const moved = await st();
  expect(Math.hypot(moved.x - saved.x, moved.y - saved.y)).toBeGreaterThan(3);
  expect(moved.health).toBe(30);
  await game.keyboard.press('F9');
  await expect(message, 'after F9').toContainText('Game loaded');
  const back = await st();
  expect(Math.hypot(back.x - saved.x, back.y - saved.y), 'F9 brings back where the player was').toBeLessThan(0.3);
  expect(back.health, 'and their health').toBe(saved.health);

  await game.evaluate(() => window.sfm.play.damage(10_000));
  await expect(game.getByTestId('play-dead')).toBeVisible();
  await expect(game.getByTestId('play-dead-load'), 'after a death').toContainText('Load your save');
  await game.keyboard.press('F9');
  await expect(game.getByTestId('play-dead')).toHaveCount(0);
  const again = await st();
  expect(again.dead).toBe(false);
  expect(again.health).toBe(saved.health);
  expect(Math.hypot(again.x - saved.x, again.y - saved.y)).toBeLessThan(0.3);
}

async function quickKeysProject(page: Page, touch: 'on' | 'off' = 'off'): Promise<void> {
  await page.addInitScript((on) => localStorage.setItem('sfm.play.touch', on), touch);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Quick Keys', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('Playtest: the F5 and F9 keys save and load; after a death "Load your save" shows and F9 loads it', async ({ page }) => {
  const errors = collectErrors(page);
  await quickKeysProject(page);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await quickKeys(page);
  expect(errors).toEqual([]);
});

test('exported game: the F5 and F9 keys save and load; after a death "Load your save" shows and F9 loads it', async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await quickKeysProject(page);
  const file = await exportHtml(page, 'Quick Keys', null);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await quickKeys(game);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('a new wall sign with its own words is a plain board (no EXIT green or running figure) unless its words say exit', async ({ page }) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Signs', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const look = async () => ({
    kind: await page.getByTestId('prop-sign-template').inputValue(),
    board: await page.getByTestId('prop-sign-bg').inputValue(),
    symbol: await page.getByTestId('prop-sign-icon').inputValue(),
  });
  const words = page.getByTestId('prop-sign-text');
  const sign = async (x: number, y: number, text: string) => {
    await openTab(page, 'story');
    await page.getByTestId('thing-sign').click();
    await clickCell(page, x, y);
    await expect(words).toBeFocused();
    await words.fill(text);
    await words.press('Tab');
  };

  // A new sign starts as EXIT; typed over with a room's name, it is a plain board with no picture.
  await sign(23, 8, 'STORAGE');
  expect(await look()).toEqual({ kind: 'room', board: '#2d343c', symbol: 'none' });
  // Words that say exit keep (or give back) the exit look.
  await words.fill('EMERGENCY EXIT');
  await words.press('Tab');
  expect(await look()).toEqual({ kind: 'exit', board: '#1f8a3a', symbol: 'exit' });
  await words.fill('STORAGE');
  await words.press('Tab');
  // A kind picked stays, whatever the words.
  await page.getByTestId('prop-sign-template').selectOption('warning');
  await words.fill('WET FLOOR');
  await words.press('Tab');
  expect(await look()).toEqual({ kind: 'warning', board: '#f2c230', symbol: 'warning' });
  await page.getByTestId('prop-sign-template').selectOption('room');
  await words.fill('STORAGE');
  await words.press('Tab');
  await sign(23, 6, 'SECURITY OFFICE');
  expect((await look()).symbol).toBe('none');
  await sign(23, 10, 'RESTRICTED ACCESS');
  expect((await look()).kind).toBe('room');

  // In play, three and a half cells from the wall (a picture to look at: long words on two lines, not shrunk).
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.teleport(20.5, 8.5);
    window.sfm.play.face(0);
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath('signs-3.5-cells.png') });
  expect(errors).toEqual([]);
});

/**
 * Died, then "Load your save" (the way given): the death screen goes and the player is back where the game was saved,
 * with that health. `locked`: on a computer, which element has the mouse (it must be let go while the screen shows).
 */
async function deathLoad(game: Page, load: () => Promise<void>, locked?: () => Promise<string | null>): Promise<void> {
  const st = () => game.evaluate(() => window.sfm.play.state()!);
  const saved = await st();
  await game.evaluate(() => {
    window.sfm.play.teleport(15, 9);
    window.sfm.play.setCondition(30);
    window.sfm.play.damage(10_000);
  });
  await expect(game.getByTestId('play-dead')).toBeVisible();
  if (locked) {
    await expect.poll(locked, 'the mouse let go for the death screen').toBe(null);
    // A click beside the death screen's buttons does not take the mouse back.
    await game.mouse.click(40, 60);
    await game.waitForTimeout(300);
    expect(await locked(), 'the mouse after a click beside the death screen').toBe(null);
  }
  await load();
  await expect(game.getByTestId('play-dead')).toHaveCount(0);
  const now = await st();
  expect(now.dead).toBe(false);
  expect(now.health, 'the saved health').toBe(saved.health);
  expect(Math.hypot(now.x - saved.x, now.y - saved.y), 'back where the game was saved').toBeLessThan(0.3);
}

/** In mouse-look, F5, then died twice: "Load your save" by a click, then by Enter on it focused; each goes back to mouse-look. */
async function deathLoadByMouse(game: Page): Promise<void> {
  const locked = () => game.evaluate(() => document.pointerLockElement?.getAttribute('data-testid') ?? null);
  await game.getByTestId('play-canvas').click();
  await expect.poll(locked, 'mouse-look').toBe('play-canvas');
  await game.keyboard.press('F5');
  await expect(game.getByTestId('play-message')).toContainText('Game saved');
  await deathLoad(game, () => game.getByTestId('play-dead-load').click(), locked);
  await expect.poll(locked, 'back to mouse-look after the click').toBe('play-canvas');
  await deathLoad(
    game,
    async () => {
      await game.getByTestId('play-dead-load').focus();
      await game.keyboard.press('Enter');
    },
    locked,
  );
}

test('Playtest: died with the mouse captured, the mouse is let go and "Load your save" takes a click (and Enter)', async ({ page }) => {
  const errors = collectErrors(page);
  await quickKeysProject(page);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await deathLoadByMouse(page);
  expect(errors).toEqual([]);
});

test('exported game: died with the mouse captured, the mouse is let go and "Load your save" takes a click (and Enter)', async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await quickKeysProject(page);
  const file = await exportHtml(page, 'Death Load', null);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await deathLoadByMouse(game);
  expect(errors).toEqual([]);
  await ctx.close();
});
