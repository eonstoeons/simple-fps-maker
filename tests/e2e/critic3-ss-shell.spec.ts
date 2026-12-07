/**
 * Critic 3 (shell): a player with a controller, the keyboard and Android Back (at window, as the .apk sends it, and at
 * the focused element, as the Android Studio project sends it). Each states what SHOULD happen; a failure is a bug.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const PAD = { a: 0, b: 1, start: 9, up: 12, down: 13, left: 14, right: 15 } as const;

async function fakePad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pad = {
      id: 'Critic 3 Pad (STANDARD GAMEPAD)',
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

async function tap(page: Page, button: number): Promise<void> {
  const set = (on: boolean) =>
    page.evaluate(
      ([b, on]) => ((window as unknown as { __pad: { buttons: unknown[] } }).__pad.buttons[b as number] = { pressed: on, touched: on, value: on ? 1 : 0 }),
      [button, on] as const,
    );
  await set(true);
  await page.waitForTimeout(180);
  await set(false);
  await page.waitForTimeout(250);
}

const backAtWindow = (page: Page) =>
  page.evaluate(() => {
    const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true };
    window.dispatchEvent(new KeyboardEvent('keydown', o));
    window.dispatchEvent(new KeyboardEvent('keyup', o));
  });
const backAtFocus = (page: Page) =>
  page.evaluate(() => {
    const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true, cancelable: true };
    const t = document.activeElement || document.body;
    t.dispatchEvent(new KeyboardEvent('keydown', o));
    t.dispatchEvent(new KeyboardEvent('keyup', o));
  });

const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);
const line = (page: Page) => page.evaluate(() => window.sfm.play.dialogue()?.line.text ?? null);
const lineShown = (page: Page, text: string) =>
  expect(page.getByTestId('dialogue-text'))
    .toHaveAttribute('data-full', 'yes', { timeout: 8000 })
    .then(() => expect(page.getByTestId('dialogue-text')).toContainText(text));

/** Is this element really what the player sees at its own centre (not under something else)? */
const onTop = (page: Page, testId: string) =>
  page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (!el) return 'missing';
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return hit && (el === hit || el.contains(hit)) ? 'on top' : `under ${hit?.className || hit?.tagName}`;
  }, testId);

async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 26, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(28, 8, 'exit');
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

const startPlay = async (page: Page) => {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
};

// ---------------------------------------------------------------- a conversation that can't be skipped, and Esc / Back

for (const how of ['Esc key', 'Back at window', 'Back at focus'] as const) {
  test(`B1 (${how}): a conversation that can't be skipped, with a question: Back/Esc never leaves a pause menu under the conversation, and the player can still answer`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 844, height: 390 }); // a phone on its side
    await arena(page, `Talk ${how}`);
    const talk = await page.evaluate(() => {
      const sfm = window.sfm;
      const t = sfm.addDialogue('Question', { skippable: false });
      const ask = sfm.addLine(t, 'Which way, soldier? Think before you answer.', { voiced: false });
      sfm.addChoice(t, ask, 'Left', { set: { went_left: true } });
      sfm.addChoice(t, ask, 'Right', { set: { went_right: true } });
      sfm.addChoice(t, ask, 'Back the way we came', { set: { went_back: true } });
      return t;
    });
    await startPlay(page);
    expect(await page.evaluate((id) => window.sfm.play.talk(id), talk)).toBe(true);
    await lineShown(page, 'Which way');
    if (how === 'Esc key') await page.keyboard.press('Escape');
    else if (how === 'Back at window') await backAtWindow(page);
    else await backAtFocus(page);
    await page.waitForTimeout(400);
    const paused = (await state(page)).paused;
    const menu = await page.getByTestId('play-menu').count();
    const seen = menu ? await Promise.all(['play-resume', 'play-menu'].map((id) => onTop(page, id))) : [];
    const buttons = menu
      ? await page.evaluate(() =>
          [...document.querySelectorAll('[data-testid="play-menu"] button')].map((b) => {
            const r = b.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return `${(b.textContent ?? '').trim()}: ${hit && (b === hit || b.contains(hit)) ? 'clickable' : `covered by ${(hit as HTMLElement | null)?.className}`}`;
          }),
        )
      : [];
    await page.screenshot({ path: `.agents/critic3-ss/shots/b1-${how.replace(/ /g, '-')}.png` });
    console.log(JSON.stringify({ how, paused, menu, seen, buttons }));
    // A player on a phone taps an answer they can see, while the menu is (half) open.
    let tapped: unknown = null;
    if (menu) {
      await page.getByTestId('dialogue-choices').getByText('Back the way we came').click({ force: true });
      await page.waitForTimeout(400);
      tapped = {
        flags: (await state(page)).story.flags,
        dialogue: await page.getByTestId('dialogue').count(),
        paused: (await state(page)).paused,
        menu: await page.getByTestId('play-menu').count(),
      };
      if ((await page.getByTestId('play-menu').count()) > 0) await page.keyboard.press('Escape');
      await expect(page.getByTestId('play-menu')).toHaveCount(0);
    }
    // The player answers with the keyboard (if the conversation is still there).
    if (await page.getByTestId('dialogue').count()) {
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
    }
    await expect(page.getByTestId('dialogue')).toHaveCount(0);
    const end = { flags: (await state(page)).story.flags, paused: (await state(page)).paused };
    console.log(JSON.stringify({ how, tapped, end }));
    // Either nothing happened (as on a story screen that can't be skipped), or a pause menu the player can see and use.
    expect(buttons.slice(0, 7).filter((b) => !b.endsWith('clickable')), 'pause menu buttons hidden under the conversation').toEqual([]);
    expect(end.paused).toBe(false);
    expect(errors).toEqual([]);
  });
}

// ---------------------------------------------------------------- a cutscene that can be skipped, with a question in it

test('B2: controller only, a cutscene that can be skipped asks a question: B skips the cutscene but never the question; the D-pad and A answer it; nothing pauses', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fakePad(page);
  await arena(page, 'Skip around a question');
  await page.evaluate(() => {
    const sfm = window.sfm;
    const t = sfm.addDialogue('Ask', { skippable: true });
    sfm.addLine(t, 'Listen.', { voiced: false });
    const ask = sfm.addLine(t, 'Door or vent?', { voiced: false });
    sfm.addChoice(t, ask, 'Door', { set: { took_door: true } });
    sfm.addChoice(t, ask, 'Vent', { set: { took_vent: true } });
    const doc = sfm.story.addDocument('After', { title: 'After', text: 'You chose.' });
    const cut = sfm.story.addCutscene('Ask', [{ do: 'dialogue', id: t }, { do: 'document', id: doc }, { do: 'wait', seconds: 30 }] as never, true);
    sfm.story.addEvent('Ask', { enter: { x: 10, y: 4, w: 1, h: 10 } } as never, [{ do: 'cutscene', id: cut }]);
  });
  await startPlay(page);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(10.5, 8.5);
    p.simulate({}, 0.2);
    p.holdTime(false);
  });
  await expect(page.getByTestId('cutscene')).toBeVisible();
  await lineShown(page, 'Listen.');
  await tap(page, PAD.b); // skip the cutscene (the conversation can be skipped too)
  await page.waitForTimeout(400);
  const afterB = { line: await line(page), cutscene: await page.getByTestId('cutscene').count(), menu: await page.getByTestId('play-menu').count() };
  await expect(page.getByTestId('dialogue-choices')).toBeVisible();
  await tap(page, PAD.down);
  await tap(page, PAD.a);
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  const flags = (await state(page)).story.flags;
  // What comes after the question in the cutscene happens with the answer: the document.
  await page.waitForTimeout(500);
  const doc = await page.getByTestId('doc-reader').count();
  if (doc) await tap(page, PAD.a);
  await page.waitForTimeout(300);
  // B went to the conversation (it skipped to the question); the cutscene goes on: B again skips the rest of it.
  const docLeft = await page.getByTestId('doc-reader').count();
  if (await page.getByTestId('cutscene').count()) await tap(page, PAD.b);
  await page.waitForTimeout(300);
  const end = { doc, docLeft, cutscene: await page.getByTestId('cutscene').count(), paused: (await state(page)).paused };
  console.log(JSON.stringify({ afterB, flags, end }));
  expect(afterB.menu).toBe(0);
  expect(afterB.line).toBe('Door or vent?');
  expect(flags).toContain('took_vent');
  expect(end).toMatchObject({ docLeft: 0, cutscene: 0, paused: false });
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- the keyboard twin of SH-23

test('B3: Enter held down on the score screen into the next map (key repeat) does not run through that map’s intro story', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Held Enter', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
    const first = sfm.getLevel()!.id;
    sfm.addMap('empty', 'Second');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'exit');
    sfm.story.setMapStory({ intro: sfm.story.addSequence('Arrival', [{ title: 'One' }, { title: 'Two' }, { title: 'Three' }], { skippable: false }) });
    sfm.switchMap(first);
  });
  await startPlay(page);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(16.5, 8.5);
    p.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-next')).toBeVisible();
  await page.keyboard.down('Enter');
  await expect(page.getByTestId('story-slide-title')).toBeVisible({ timeout: 15_000 });
  // The key is still held: the keyboard repeats it, as a real keyboard does.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(40);
  }
  await page.keyboard.up('Enter');
  await page.waitForTimeout(300);
  const title = await page.getByTestId('story-slide-title').textContent().catch(() => null);
  console.log(JSON.stringify({ title }));
  expect(title, 'the first slide of the next map, still').toBe('One');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- every screen in one run, mixed inputs

test('B4: one run, mixed inputs: a document re-read with Back at focus, the death screen with A, a cutscene that cannot be skipped showing story slides with Back at window; one press, one thing; no pause behind anything', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await fakePad(page);
  await arena(page, 'Mixed');
  await page.evaluate(() => {
    const sfm = window.sfm;
    const doc = sfm.story.addDocument('Note', { title: 'A note', pages: [{ text: 'Page one.', image: null }, { text: 'Page two.', image: null }] });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
    const seq = sfm.story.addSequence('Memory', [{ title: 'M1' }, { title: 'M2' }], { skippable: false });
    const cut = sfm.story.addCutscene('Remember', [{ do: 'sequence', id: seq }, { do: 'wait', seconds: 0.3 }] as never, false);
    sfm.story.addEvent('Remember', { enter: { x: 14, y: 4, w: 1, h: 10 } } as never, [{ do: 'cutscene', id: cut }]);
  });
  await startPlay(page);
  const noMenu = async (after: string) => {
    await page.waitForTimeout(250);
    await expect(page.getByTestId('play-menu'), `pause menu after ${after}`).toHaveCount(0);
    expect((await state(page)).paused, `paused after ${after}`).toBe(false);
  };
  const readDoc = () =>
    page.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(8.5, 6.5);
      p.face(270);
      p.use(0.1);
    });
  for (const time of ['first', 'again']) {
    await readDoc();
    await expect(page.getByTestId('doc-reader')).toBeVisible();
    await tap(page, PAD.right);
    await expect(page.getByTestId('doc-page')).toHaveText('2 / 2');
    // Focus a button inside the document (as a tap would), then Android Studio's Back at the focus.
    await page.locator('[data-testid="doc-reader"] button').first().focus();
    await backAtFocus(page);
    await expect(page.getByTestId('doc-reader')).toHaveCount(0);
    await noMenu(`Back at focus on a document read ${time}`);
  }
  // Dead: B does nothing, A starts again, once.
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead')).toBeVisible();
  await tap(page, PAD.b);
  await expect(page.getByTestId('play-dead')).toBeVisible();
  await tap(page, PAD.start);
  await expect(page.getByTestId('play-dead')).toBeVisible();
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await tap(page, PAD.a);
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
  await noMenu('A on the death screen');
  // A cutscene that cannot be skipped shows story slides: Back at window does nothing; A goes one slide.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(14.5, 8.5);
    p.simulate({}, 0.2);
    p.holdTime(false);
  });
  await expect(page.getByTestId('story-slide-title')).toHaveText('M1', { timeout: 8000 });
  await backAtWindow(page);
  await page.waitForTimeout(250);
  await expect(page.getByTestId('story-slide-title')).toHaveText('M1');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await tap(page, PAD.a);
  await expect(page.getByTestId('story-slide-title')).toHaveText('M2');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await expect(page.getByTestId('cutscene')).toHaveCount(0, { timeout: 8000 });
  await noMenu('the cutscene');
  expect(errors).toEqual([]);
});
