/**
 * Critic (shell), held out from the builder: keys on focused buttons in the pause menu and on the score screen,
 * the title screen's layout editor, a controller in dialogues and cutscenes, Continue in a one-map export,
 * touch mid-press (rotate, death), and export fetching its own script past the browser cache (GEN-3).
 */
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const SHOTS = resolve('.agents/critic3-ss/c1shell-shots');
const escapeDown = (page: Page) => page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' })));
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

async function arena(page: Page, twoMaps = false): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (twoMaps) => {
    const sfm = window.sfm;
    await sfm.newProject('Held out', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
    if (twoMaps) {
      sfm.addMap('empty', 'Second');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(16, 8, 'exit');
    }
  }, twoMaps);
  await expect(page.getByTestId('editor')).toBeVisible();
}

// ---------------------------------------------------------------- keys on focused buttons

test('pause menu: Enter on a focused button presses that button (Restart), as Space does; Esc after a slider closes the menu', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-new').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(12.5, 8.5);
  });
  // Esc after a slider (a real click puts the focus on it).
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: resolve(SHOTS, 'heldout-pause.png'), animations: 'disabled' });
  await page.getByTestId('play-vol-music').click();
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid)).toBe('play-vol-music');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu'), 'Esc after touching a slider').toHaveCount(0);
  // Space on the focused Restart: restarts (sanity: how a focused button should behave).
  await page.keyboard.press('Escape');
  await page.getByTestId('play-restart').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await expect.poll(async () => (await state(page)).x, { message: 'Space on Restart restarts' }).toBeLessThan(7.5);
  // Enter on the focused Restart: the same.
  await page.evaluate(() => window.sfm.play.teleport(12.5, 8.5));
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-restart').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const after = { menuOpen: (await page.getByTestId('play-menu').count()) > 0, x: (await state(page)).x };
  expect(after.x, `Enter on the focused Restart button (menu open after: ${after.menuOpen})`).toBeLessThan(7.5);
  expect(errors).toEqual([]);
});

test('score screen of the last map: Enter on the focused "Play this map again" plays the map again (not "The end")', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-new').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(16.5, 8.5);
    p.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-done')).toBeVisible();
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: resolve(SHOTS, 'heldout-score.png'), animations: 'disabled' });
  await page.getByTestId('play-again').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  const screen = await page.evaluate(() => window.sfm.shell.screen());
  expect(screen, 'screen after Enter on the focused "Play this map again"').toBe('play');
  expect((await state(page)).finished).toBe(false);
  expect(errors).toEqual([]);
});

test('episode card: Enter on a focused difficulty button picks it and does not begin; Space on Begin begins', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, true);
  const camp = await page.evaluate(() => {
    const sfm = window.sfm;
    const [a, b] = sfm.getProject()!.levels.map((l) => l.id);
    const e1 = sfm.story.addEpisode('Part one', [a]);
    const e2 = sfm.story.addEpisode('Part two', [b]);
    return sfm.story.addCampaign('Two parts', [e1, e2], { titleCards: true, difficulty: { choose: true, default: 'medium', changeBetweenEpisodes: true } } as never);
  });
  expect(await page.evaluate((c) => window.sfm.play.startGame(`campaign:${c}`), camp)).toBe(true);
  await page.getByTestId('title-new').click();
  await expect(page.getByTestId('episode-card')).toBeVisible();
  await page.getByTestId('episode-card-go').focus();
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(16.5, 8.5);
    p.simulate({}, 0.3);
  });
  // Through whatever screens stand between the episodes, with clicks.
  for (let i = 0; i < 6 && !(await page.getByTestId('episode-card').isVisible()); i++) {
    for (const id of ['play-next', 'episode-done-go', 'story-next']) {
      const b = page.getByTestId(id);
      if (await b.isVisible()) await b.click();
    }
    await page.waitForTimeout(300);
  }
  await expect(page.getByTestId('episode-card-title')).toHaveText('Part two');
  await expect(page.getByTestId('card-difficulty-hard')).toBeVisible();
  await page.getByTestId('card-difficulty-hard').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.sfm.shell.screen()), 'Enter on a focused difficulty: still on the card').toBe('card');
  await expect(page.getByTestId('card-difficulty-hard')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- title screen layout editor (touch)

test.describe('phone', () => {
  test.use({ viewport: { width: 900, height: 500 }, hasTouch: true, isMobile: true });

  test('title screen: Back/Esc closes "Move and size the on-screen controls" opened from Options', async ({ page }) => {
    const errors = collectErrors(page);
    await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'on'));
    await arena(page);
    expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
    await page.getByTestId('title-options').click();
    await page.getByTestId('play-touch-layout').click();
    await expect(page.getByTestId('touch-layout-editor')).toBeVisible();
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: resolve(SHOTS, 'heldout-touch-layout-title.png'), animations: 'disabled' });
    await escapeDown(page);
    await expect(page.getByTestId('touch-layout-editor'), 'layout editor after Back on the title screen').toHaveCount(0, { timeout: 2000 });
    expect(errors).toEqual([]);
  });

  async function phone(page: Page): Promise<CDPSession> {
    await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'on'));
    await page.goto('/');
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Touch', 'empty');
      sfm.createRoom(4, 4, 40, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
    });
    await expect(page.getByTestId('editor')).toBeVisible();
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    return page.context().newCDPSession(page);
  }
  const drift = async (page: Page) => {
    const a = await state(page);
    await page.waitForTimeout(800);
    const b = await state(page);
    return Math.hypot(b.x - a.x, b.y - a.y);
  };

  test('touch: rotate the phone mid-press, then lift: the player stands still; lift mid-move: stands still', async ({ page }) => {
    const errors = collectErrors(page);
    const cdp = await phone(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 300, id: 1 }] });
    for (const y of [280, 250, 220]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y, id: 1 }] });
    await page.waitForTimeout(300);
    const x0 = (await state(page)).x;
    expect(x0, 'the stick walks the player').toBeGreaterThan(6.6);
    // Rotate: portrait.
    await page.setViewportSize({ width: 500, height: 900 });
    await page.waitForTimeout(300);
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: resolve(SHOTS, 'heldout-touch-rotated.png') });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: 200, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await drift(page), 'walks on after rotating and lifting the finger').toBeLessThan(0.05);
    // Back to landscape; a plain press, move and lift.
    await page.setViewportSize({ width: 900, height: 500 });
    await page.waitForTimeout(300);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 300, id: 2 }] });
    for (const y of [280, 250, 220]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y, id: 2 }] });
    await page.waitForTimeout(200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await drift(page), 'walks on after lifting mid-move').toBeLessThan(0.05);
    expect(errors).toEqual([]);
  });

  test('touch: die mid-press (controls go away), lift, start again: the player stands still', async ({ page }) => {
    const errors = collectErrors(page);
    const cdp = await phone(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 300, id: 1 }] });
    for (const y of [280, 250, 220]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y, id: 1 }] });
    await page.waitForTimeout(200);
    await page.evaluate(() => window.sfm.play.damage(1000));
    await expect(page.getByTestId('play-dead')).toBeVisible();
    await expect(page.getByTestId('touch-controls')).toHaveCount(0);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    // Start again the way a phone player does: a tap on Restart.
    // Adapted (FXC): since ACC-13 (on purpose) the death screen's buttons take a press only 0.7 s after the death, so a
    // late shot is not a Restart. The tap waits for the button to take it; it is still a real tap on Restart.
    await expect(page.getByTestId('play-dead-restart')).toBeEnabled();
    const box = (await page.getByTestId('play-dead-restart').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 3 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByTestId('play-dead')).toHaveCount(0);
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    expect(await drift(page), 'walks on alone after dying mid-press').toBeLessThan(0.05);
    expect(errors).toEqual([]);
  });
});

// ---------------------------------------------------------------- controller

test('controller only: B closes a document, A goes through a story screen and a conversation (D-pad + A answers), B skips one, A skips a cutscene; none of them opens the pause menu', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.addInitScript(() => {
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
  await arena(page);
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    const doc = sfm.story.addDocument('Note', { title: 'A note', text: 'Read me.' });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
    const seq = sfm.story.addSequence('Memory', [{ title: 'One' }, { title: 'Two' }, { title: 'Three' }]);
    sfm.story.addEvent('Remember', { enter: { x: 12, y: 4, w: 2, h: 10 } } as never, [{ do: 'sequence', id: seq }]);
    const talk = sfm.addDialogue('Guard', { pause: true, skippable: false });
    sfm.addLine(talk, 'First line.', { voiced: false });
    const ask = sfm.addLine(talk, 'Which way?', { voiced: false });
    const left = sfm.addLine(talk, 'Left it is.', { voiced: false, next: 'end', set: { went_left: true } });
    const right = sfm.addLine(talk, 'Right it is.', { voiced: false, next: 'end', set: { went_right: true } });
    sfm.addChoice(talk, ask, 'Left', { goto: left });
    sfm.addChoice(talk, ask, 'Right', { goto: right });
    const chat = sfm.addDialogue('Chatter', { pause: true, skippable: true });
    sfm.addLine(chat, 'Blah one.', { voiced: false });
    sfm.addLine(chat, 'Blah two.', { voiced: false });
    const cut = sfm.story.addCutscene('Long look', [{ do: 'wait', seconds: 60 }], true);
    return { talk, chat, cut };
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const setButton = (b: number, on: boolean) =>
    page.evaluate(
      ([b, on]) => ((window as unknown as { __pad: { buttons: unknown[] } }).__pad.buttons[b as number] = { pressed: on, touched: on, value: on ? 1 : 0 }),
      [b, on] as const,
    );
  const menuOpen = async () => (await page.getByTestId('play-menu').count()) > 0;
  const strays: string[] = [];
  /**
   * Press and let go of a controller button (0 A, 1 B, 13 D-pad down). Note a pause menu it opened, and close it (Resume)
   * so the next step can be tried. (Start does not close it while a story screen or conversation is up.)
   */
  const tap = async (button: number, what: string) => {
    await setButton(button, true);
    await page.waitForTimeout(200);
    await setButton(button, false);
    await page.waitForTimeout(250);
    if (await menuOpen()) {
      strays.push(what);
      await page.getByTestId('play-resume').dispatchEvent('click');
      await expect(page.getByTestId('play-menu')).toHaveCount(0);
    }
  };
  // A document: B closes it.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 6.5);
    p.face(270);
    p.use(0.1);
  });
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await tap(1, 'B on a document');
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  // A three-slide story screen: A, A, A.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(12.5, 8.5);
    p.simulate({}, 0.2);
  });
  await expect(page.getByTestId('story-slide-title')).toHaveText('One');
  for (const n of ['Two', 'Three']) {
    await tap(0, `A on a story screen (to ${n})`);
    await expect(page.getByTestId('story-slide-title')).toHaveText(n);
  }
  await tap(0, 'A on the last story slide');
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  // A conversation that waits: A, the D-pad and A for an answer.
  const line = () => page.evaluate(() => window.sfm.play.dialogue()?.line.text ?? null);
  const full = () => expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 5000 });
  await page.evaluate((d) => window.sfm.play.talk(d), ids.talk);
  await expect.poll(line).toBe('First line.');
  await full();
  await tap(0, 'A in a conversation');
  await expect.poll(line).toBe('Which way?');
  await full();
  expect(await page.evaluate(() => window.sfm.play.dialogue()?.choices?.length ?? 0), 'the answers are on screen').toBe(2);
  await tap(13, 'D-pad down on the answers');
  await tap(0, 'A on an answer');
  await expect.poll(line).toBe('Right it is.');
  await full();
  await tap(0, 'A on the last line');
  await expect.poll(line, { message: 'conversation over' }).toBeNull();
  // B skips a skippable conversation.
  await page.evaluate((d) => window.sfm.play.talk(d), ids.chat);
  await expect.poll(line).toBe('Blah one.');
  await tap(1, 'B on a skippable conversation');
  await expect.poll(line, { message: 'B skipped the conversation' }).toBeNull();
  // A skips a cutscene.
  await page.evaluate((c) => window.sfm.play.playCutscene(c), ids.cut);
  await expect(page.getByTestId('cutscene')).toBeVisible();
  await tap(0, 'A on a cutscene');
  await expect(page.getByTestId('cutscene'), 'A skipped the cutscene').toHaveCount(0);
  expect(strays, 'controller presses that also opened the pause menu').toEqual([]);
  const st = await state(page);
  expect({ paused: st.paused, dead: st.dead }).toEqual({ paused: false, dead: false });
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- exported games

test('one-map export: Continue (Enter on it, focused) goes back into that map; the save still points at it', async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await arena(page, true);
  const second = await page.evaluate(() => window.sfm.getProject()!.levels[1].id);
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-title').fill('One Map');
  await page.getByTestId('export-title').blur();
  await page.getByTestId('export-target').selectOption(`map:${second}`);
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const out = resolve('.agents/critic3-ss/c1shell-exports');
  mkdirSync(out, { recursive: true });
  const file = resolve(out, `one-map-${Date.now()}.html`);
  await download.saveAs(file);
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await expect(game.locator('.play-map')).toHaveText('Second');
  await game.keyboard.press('Escape');
  await game.getByTestId('play-exit').click();
  await game.reload();
  await expect(game.getByTestId('title-continue')).toContainText('Second');
  await game.getByTestId('title-continue').focus();
  await game.keyboard.press('Enter');
  await expect.poll(() => game.evaluate(() => window.sfm.shell.screen())).toBe('play');
  await expect(game.locator('.play-map')).toHaveText('Second');
  expect(await game.evaluate(() => window.sfm.shell.position())).toMatchObject({ level: 0 });
  const save = await game.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('sfm.save.'))
      .map((k) => localStorage.getItem(k))
      .join(),
  );
  expect(save).toContain(`map:${second}`);
  // Finish it: the score screen, then The end.
  await game.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(16.5, 8.5);
    p.simulate({}, 0.3);
  });
  await expect(game.getByTestId('play-done')).toContainText('You finished the game!');
  await game.keyboard.press('Enter');
  await expect(game.getByTestId('the-end')).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('GEN-3: the served app fetches its own script for an export past the browser cache, and the export works', async ({ page }) => {
  test.setTimeout(120_000);
  await arena(page);
  const seen: Record<string, string>[] = [];
  page.on('request', (r) => {
    if (/\/assets\/index-[^/]+\.js$/.test(r.url())) void r.allHeaders().then((h) => seen.push(h));
  });
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  expect(download.suggestedFilename()).toMatch(/\.html$/);
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  await expect.poll(() => seen.length).toBeGreaterThan(0);
  const h = seen[seen.length - 1];
  console.log('[critic] export script request headers', JSON.stringify(h));
  // fetch(..., { cache: 'no-store' }) asks with Cache-Control/Pragma no-cache and no validators.
  expect(h['cache-control'] ?? h['pragma'] ?? '', 'asked past the cache').toMatch(/no-cache/);
  expect(h['if-none-match'] ?? h['if-modified-since'], 'no cache validators').toBeUndefined();
});

test('Android Back (what MainActivity.onBackPressed runs) on a document closes it and does not also open the pause menu', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const doc = sfm.story.addDocument('Note', { title: 'A note', text: 'Read me.' });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 6.5);
    p.face(270);
    p.use(0.1);
  });
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  // src/export/android.ts MainActivity.onBackPressed, word for word.
  await page.evaluate(() =>
    (function () {
      const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true };
      window.dispatchEvent(new KeyboardEvent('keydown', o));
      window.dispatchEvent(new KeyboardEvent('keyup', o));
    })(),
  );
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('play-menu'), 'pause menu after Back closed the document').toHaveCount(0);
  expect(errors).toEqual([]);
});
