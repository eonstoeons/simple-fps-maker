/**
 * Critic 2 (shell), held out from the builder: a controller-only player through story that a cutscene opens, the
 * map's own intro and outro and the score screen; the served app exporting twice (Android Studio, then web) with a
 * title full of accents and an emoji; keys on focused buttons in documents and conversations.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readZip } from '../../src/project/zip';
import { collectErrors } from './helpers';

const OUT = resolve('.agents/critic3-ss/c2shell-heldout-exports');
const PAD = { a: 0, b: 1, start: 9, left: 14, right: 15 } as const;

async function fakePad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pad = {
      id: 'Held-out Pad (STANDARD GAMEPAD)',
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

/** Press and let go of a controller button. */
async function tap(page: Page, button: number): Promise<void> {
  const set = (on: boolean) =>
    page.evaluate(
      ([b, on]) => ((window as unknown as { __pad: { buttons: unknown[] } }).__pad.buttons[b as number] = { pressed: on, touched: on, value: on ? 1 : 0 }),
      [button, on] as const,
    );
  await set(true);
  await page.waitForTimeout(150);
  await set(false);
  await page.waitForTimeout(250);
}

async function arena(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Held out 2', 'empty');
    sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(26, 8, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

const line = (page: Page) => page.evaluate(() => window.sfm.play.dialogue()?.line.text ?? null);
const walkTo = (page: Page, x: number) =>
  page.evaluate((x) => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(x, 8.5);
    p.simulate({}, 0.2);
  }, x);
async function noMenu(page: Page, after: string): Promise<void> {
  await expect(page.getByTestId('play-menu'), `the pause menu after ${after}`).toHaveCount(0);
  expect((await page.evaluate(() => window.sfm.play.state()!)).paused, `paused after ${after}`).toBe(false);
}

// ---------------------------------------------------------------- controller

test('controller only: a cutscene that cannot be skipped shows a document, a story screen and a conversation; B and A get through each, one press at a time', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fakePad(page);
  await arena(page);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const doc = sfm.story.addDocument('Orders', { title: 'Orders', text: 'Hold the line.' });
    const seq = sfm.story.addSequence('Flash', [{ title: 'Flash one' }, { title: 'Flash two' }], { skippable: false });
    const talk = sfm.addDialogue('Briefing', { pause: true, skippable: false });
    sfm.addLine(talk, 'Briefing one.', { voiced: false });
    sfm.addLine(talk, 'Briefing two.', { voiced: false });
    const cut = sfm.story.addCutscene(
      'Arrival',
      [{ do: 'document', id: doc }, { do: 'wait', seconds: 0.3 }, { do: 'sequence', id: seq }, { do: 'wait', seconds: 0.3 }, { do: 'dialogue', id: talk }, { do: 'wait', seconds: 0.3 }] as never,
      false,
    );
    sfm.story.addEvent('Arrive', { enter: { x: 10, y: 4, w: 1, h: 10 } } as never, [{ do: 'cutscene', id: cut }]);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await walkTo(page, 10.5);
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await expect(page.getByTestId('cutscene')).toBeVisible();
  // The document the cutscene shows: B closes it.
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await tap(page, PAD.b);
  await expect(page.getByTestId('doc-reader'), 'B closes a document a cutscene shows').toHaveCount(0);
  // The story screen it shows next: A goes one slide a press.
  await expect(page.getByTestId('story-slide-title')).toHaveText('Flash one', { timeout: 5000 });
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-slide-title'), 'A on a story screen a cutscene shows').toHaveText('Flash two');
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  // Its conversation: A goes on one line a press.
  await expect.poll(() => line(page), { timeout: 5000 }).toBe('Briefing one.');
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 5000 });
  await tap(page, PAD.a);
  await expect.poll(() => line(page), { message: 'A on a conversation in a cutscene' }).toBe('Briefing two.');
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 5000 });
  await tap(page, PAD.a);
  await expect.poll(() => line(page)).toBeNull();
  await expect(page.getByTestId('cutscene'), 'the cutscene ends').toHaveCount(0, { timeout: 5000 });
  await noMenu(page, 'the cutscene');
  expect(errors).toEqual([]);
});

test("controller only: the map's intro, a two-page document (D-pad turns pages), Start in and out of the pause menu, the outro and the score screen: one press, one thing", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fakePad(page);
  await arena(page);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const intro = sfm.story.addSequence('Intro', [{ title: 'In one' }, { title: 'In two' }, { title: 'In three' }], { skippable: false });
    const outro = sfm.story.addSequence('Outro', [{ title: 'Out one' }, { title: 'Out two' }], { skippable: false });
    sfm.story.setMapStory({ intro, outro });
    const doc = sfm.story.addDocument('Letter', {
      title: 'Letter',
      pages: [
        { text: 'Page one.', image: null },
        { text: 'Page two.', image: null },
      ],
    });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  // The intro: one slide a press.
  await expect(page.getByTestId('story-slide-title')).toHaveText('In one', { timeout: 10_000 });
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-slide-title')).toHaveText('In two');
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-slide-title')).toHaveText('In three');
  // Start does not open the pause menu over a story screen.
  await tap(page, PAD.start);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await noMenu(page, 'the intro');
  // Start opens and closes the pause menu, once a press.
  await tap(page, PAD.start);
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await tap(page, PAD.start);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  // A document: the D-pad turns its pages; A closes it.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 6.5);
    p.face(270);
    p.use(0.1);
  });
  await expect(page.getByTestId('doc-page')).toHaveText('1 / 2');
  await tap(page, PAD.right);
  await expect(page.getByTestId('doc-page')).toHaveText('2 / 2');
  await tap(page, PAD.left);
  await expect(page.getByTestId('doc-page')).toHaveText('1 / 2');
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await tap(page, PAD.a);
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await noMenu(page, 'the document');
  // The exit: the outro, one slide a press; the press that ends it does not also press the score screen's button.
  await walkTo(page, 26.5);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Out one', { timeout: 5000 });
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Out two');
  await tap(page, PAD.a);
  await expect(page.getByTestId('play-done')).toBeVisible();
  await page.waitForTimeout(400);
  await expect(page.getByTestId('play-done'), 'still on the score screen after the outro').toBeVisible();
  // A: the score screen's main button (a playtest: play from the start, so the intro again).
  await tap(page, PAD.a);
  await expect(page.getByTestId('play-done')).toHaveCount(0);
  await expect(page.getByTestId('story-slide-title')).toHaveText('In one', { timeout: 10_000 });
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- keys on focused buttons

test('conversation: Enter on a focused answer takes that answer, not the highlighted one; plain Enter takes the highlighted one', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  const talk = await page.evaluate(() => {
    const sfm = window.sfm;
    const t = sfm.addDialogue('Ask', { pause: true, skippable: false });
    const q = sfm.addLine(t, 'Pick one?', { voiced: false });
    sfm.addChoice(t, q, 'Red', { set: { red: true } });
    sfm.addChoice(t, q, 'Green', { set: { green: true } });
    sfm.addChoice(t, q, 'Blue', { set: { blue: true } });
    return t;
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const flags = async () => (await page.evaluate(() => window.sfm.play.state()!)).story.flags;
  for (const [focus, want] of [
    [2, 'blue'],
    [null, 'green'],
  ] as const) {
    expect(await page.evaluate((t) => window.sfm.play.talk(t), talk)).toBe(true);
    await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 5000 });
    await page.keyboard.press('ArrowDown'); // Green is highlighted
    await expect(page.getByTestId('dialogue-choice-1')).toHaveClass(/\bon\b/);
    if (focus !== null) await page.getByTestId(`dialogue-choice-${focus}`).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('dialogue')).toHaveCount(0);
    expect(await flags(), `Enter with ${focus === null ? 'nothing' : `answer ${focus}`} focused`).toContain(want);
    await page.waitForTimeout(250);
    await expect(page.getByTestId('play-menu')).toHaveCount(0);
  }
  expect((await flags()).filter((f) => ['red', 'green', 'blue'].includes(f)).sort()).toEqual(['blue', 'green']);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- exporting from the served app

test('served app, one session: Android Studio project then web page, for a title with accents and an emoji: one fetch of the app, a plain ASCII folder, the path override, and the web game plays offline to the score screen', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  let fetched = 0;
  page.on('request', (r) => {
    if (/\/assets\/[^/]+\.js$/.test(new URL(r.url()).pathname) && r.resourceType() === 'fetch') fetched++;
  });
  await arena(page);
  const title = 'Café Noël — Ünïcode 🎮 à la carte';
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-title').fill(title);
  await page.getByTestId('export-title').blur();
  await page.getByTestId('export-platform-android').click();
  if (await page.getByTestId('export-package-from-title').count()) await page.getByTestId('export-package-from-title').click();
  await page.getByTestId('export-android-kind').getByText('Android Studio project (.zip)').click();
  const [dl1] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  const studio = resolve(OUT, `studio-${Date.now()}.zip`);
  await dl1.saveAs(studio);
  await expect(page.getByTestId('export-done')).toContainText('Saved', { timeout: 60_000 });
  console.log('[critic2] studio download name:', dl1.suggestedFilename());
  // The second export, same dialog session: the web page.
  await page.getByTestId('export-platform-html').click();
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  const html = resolve(OUT, `web-${Date.now()}.html`);
  await dl2.saveAs(html);
  await expect(page.getByTestId('export-done')).toContainText('Saved', { timeout: 60_000 });
  expect(await page.getByTestId('export-done').innerText()).not.toMatch(/did not work|failed/i);
  await page.keyboard.press('Escape');
  expect(fetched, 'times the app script was fetched for two exports').toBe(1);
  expect(errors).toEqual([]);

  const files = await readZip(new Uint8Array(readFileSync(studio)));
  const names = [...files.keys()];
  const root = names[0].split('/')[0];
  console.log('[critic2] studio folder:', root);
  expect(root).toMatch(/^[A-Za-z0-9._-]+$/);
  expect(root).toBe('CafeNoelUnicodealacarte-android');
  expect(names.every((n) => n.startsWith(`${root}/`)), 'every file in the one ASCII folder').toBe(true);
  const props = new TextDecoder().decode(files.get(`${root}/gradle.properties`)!);
  expect(props).toContain('android.overridePathCheck=true');
  const game = new TextDecoder().decode(files.get(names.find((n) => n.endsWith('assets/game.html'))!)!);
  expect(game).toMatch(/id="sfm-game"[^>]*>[A-Za-z0-9+/=]{1000,}</);
  const strings = new TextDecoder().decode(files.get(names.find((n) => n.endsWith('res/values/strings.xml'))!)!);
  expect(strings).toContain('Café Noël — Ünïcode 🎮 à la carte');

  // The web page, opened from disk with no network: title screen to the score screen.
  await ctx.setOffline(true);
  const g = await ctx.newPage();
  const gameErrors = collectErrors(g);
  await g.goto(pathToFileURL(html).href);
  await expect(g.getByTestId('title-name')).toHaveText(title, { timeout: 60_000 });
  await g.getByTestId('title-new').click();
  await expect.poll(() => g.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const finished = await g.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(26.5, 8.5);
    return p.simulate({}, 0.3).finished;
  });
  expect(finished).toBe(true);
  await expect(g.getByTestId('play-done')).toContainText('You finished the game!');
  expect(gameErrors).toEqual([]);
  await ctx.close();
});

// ---------------------------------------------------------------- Android Back as the shipped .apk sends it

test('.apk Back (Esc at window, as android-shell MainActivity sends it) on a document read a second time, and on a skippable story screen: one thing, no pause as well', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await arena(page);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const doc = sfm.story.addDocument('Note', { title: 'A note', text: 'Read me.' });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
    const seq = sfm.story.addSequence('Flash', [{ title: 'Skip me' }, { title: 'Never seen' }], { skippable: true });
    sfm.story.addEvent('Flash', { enter: { x: 13, y: 4, w: 1, h: 10 } } as never, [{ do: 'sequence', id: seq }]);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const apkBack = () =>
    page.evaluate(() =>
      (function () {
        const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true };
        window.dispatchEvent(new KeyboardEvent('keydown', o));
        window.dispatchEvent(new KeyboardEvent('keyup', o));
      })(),
    );
  const seen: string[] = [];
  for (const reading of ['first', 'second']) {
    await page.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(8.5, 6.5);
      p.face(270);
      p.use(0.1);
    });
    await expect(page.getByTestId('doc-reader')).toBeVisible();
    await apkBack();
    await expect(page.getByTestId('doc-reader')).toHaveCount(0);
    await page.waitForTimeout(300);
    seen.push(`${reading} reading: pause menu ${await page.getByTestId('play-menu').count()}`);
    if (await page.getByTestId('play-menu').count()) await page.getByTestId('play-resume').click();
    await page.evaluate(() => window.sfm.play.teleport(11.5, 8.5));
  }
  await walkTo(page, 13.5);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Skip me');
  await apkBack();
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await page.waitForTimeout(300);
  seen.push(`skippable story: pause menu ${await page.getByTestId('play-menu').count()}`);
  expect(seen.join('; ')).toBe('first reading: pause menu 0; second reading: pause menu 0; skippable story: pause menu 0');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- SH-21: the game's keys win in play

test('in play the game keys win whatever has the focus: the editor Play button focused (Space jumps, the playtest is not restarted), after the score screen and Restart with the mouse', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await arena(page);
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const jumps = async (when: string) => {
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.onGround), { message: `${when}: standing` }).toBe(true);
    const top = page.evaluate(
      () =>
        new Promise<number>((done) => {
          let z = 0;
          const t0 = performance.now();
          const look = () => {
            z = Math.max(z, window.sfm.play.state()!.z);
            if (performance.now() - t0 < 700) requestAnimationFrame(look);
            else done(z);
          };
          look();
        }),
    );
    await page.keyboard.press('Space');
    expect(await top, `${when}: Space jumps`).toBeGreaterThan(0.5);
  };
  await page.getByTestId('play-button').focus();
  const frames = await page.evaluate(() => window.sfm.play.state()!.frames);
  await jumps('the editor Play button focused');
  expect(await page.evaluate(() => window.sfm.play.state()!.frames), 'the same playtest goes on').toBeGreaterThan(frames);
  // Enter pauses, Enter resumes, the same playtest.
  await page.getByTestId('play-button').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  // The score screen: "Play this map again" with the mouse; then Space and Enter are the game's.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(26.5, 8.5);
    p.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-done')).toBeVisible();
  await page.getByTestId('play-again').click();
  await expect(page.getByTestId('play-done')).toHaveCount(0);
  await jumps('after the score screen');
  // Restart with the mouse from the pause menu; then die: Enter restarts.
  await page.keyboard.press('Escape');
  await page.getByTestId('play-restart').click();
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await jumps('after Restart in the pause menu');
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
  await noMenu(page, 'Enter on the death screen');
  expect(errors).toEqual([]);
});
