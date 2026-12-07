/**
 * Critic 2 (shell): keyboard, Android Back and the layout editor, by hand. Exploratory; failures are findings.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { collectErrors } from './helpers';

const SHOTS = resolve('.agents/critic3-ss/shots');

function wav(seconds: number, freq: number): Buffer {
  const rate = 22050;
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), 44 + i * 2);
  return b;
}

async function arena(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Probe2', 'empty');
    sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(26, 8, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

const st = (page: Page) => page.evaluate(() => window.sfm.play.state()!);
const backAtWindow = (page: Page) =>
  page.evaluate(() => {
    const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true };
    window.dispatchEvent(new KeyboardEvent('keydown', o));
    window.dispatchEvent(new KeyboardEvent('keyup', o));
  });
/** The Android Studio project's Back, word for word. */
const backAtFocus = (page: Page) =>
  page.evaluate(() =>
    (function () {
      const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true, cancelable: true };
      const t = document.activeElement || document.body;
      t.dispatchEvent(new KeyboardEvent('keydown', o));
      t.dispatchEvent(new KeyboardEvent('keyup', o));
    })(),
  );
const readDoc = (page: Page) =>
  page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 6.5);
    p.face(270);
    p.use(0.1);
  });

test('document with a recording: Enter on the focused audio button plays it and the document stays; Space on Prev; Enter on the X closes once', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  await page.getByTestId('tab-library').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import-sound').click();
  await (await chooser).setFiles([{ name: 'Voice.wav', buffer: wav(4, 300), mimeType: 'audio/wav' }]);
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.assets.filter((a) => a.kind === 'sound').length)).toBe(1);
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const sfm = window.sfm;
    const audio = sfm.getProject()!.assets.find((a) => a.kind === 'sound')!.id;
    const doc = sfm.story.addDocument('Tape', {
      title: 'Tape',
      pages: [
        { text: 'One.', image: null },
        { text: 'Two.', image: null },
      ],
      audio,
    } as never);
    sfm.placeThing(8, 5, 'document', { props: { doc } });
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await readDoc(page);
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await expect(page.getByTestId('doc-audio')).toBeVisible();
  const label0 = await page.getByTestId('doc-audio').innerText();
  await page.getByTestId('doc-audio').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('doc-reader'), 'Enter on the focused audio button keeps the document open').toBeVisible();
  const label1 = await page.getByTestId('doc-audio').innerText();
  console.log('[critic2] audio button before/after Enter:', label0, '|', label1);
  expect(label1).not.toBe(label0);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  expect(await page.getByTestId('doc-audio').innerText()).toBe(label0);
  // Next page with Space, then Prev with Enter.
  await page.getByTestId('doc-next').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('doc-page')).toHaveText('2 / 2');
  await page.getByTestId('doc-prev').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('doc-page')).toHaveText('1 / 2');
  // The X: Enter closes it, once: no pause menu.
  await page.getByTestId('doc-close').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  expect((await st(page)).paused).toBe(false);
  expect(errors).toEqual([]);
});

test('story screen: Space on focused Skip skips all; Enter/Space on focused Next goes one slide (not two)', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const a = sfm.story.addSequence('A', [{ title: 'A1' }, { title: 'A2' }, { title: 'A3' }, { title: 'A4' }], { skippable: true });
    sfm.story.addEvent('A', { enter: { x: 10, y: 4, w: 1, h: 10 } } as never, [{ do: 'sequence', id: a }]);
    const b = sfm.story.addSequence('B', [{ title: 'B1' }, { title: 'B2' }], { skippable: true });
    sfm.story.addEvent('B', { enter: { x: 13, y: 4, w: 1, h: 10 } } as never, [{ do: 'sequence', id: b }]);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(10.5, 8.5);
    p.simulate({}, 0.2);
  });
  await expect(page.getByTestId('story-slide-title')).toHaveText('A1');
  await page.getByTestId('story-next').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('story-slide-title')).toHaveText('A2');
  await page.waitForTimeout(200);
  await expect(page.getByTestId('story-slide-title')).toHaveText('A2');
  await page.getByTestId('story-next').focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  await expect(page.getByTestId('story-slide-title')).toHaveText('A3');
  // Plain Enter (nothing focused) still goes one.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('story-slide-title')).toHaveText('A4');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(13.5, 8.5);
    p.simulate({}, 0.2);
  });
  await expect(page.getByTestId('story-slide-title')).toHaveText('B1');
  await page.getByTestId('story-skip').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('conversation: Enter on a focused answer takes that answer, not the highlighted one', async ({ page }) => {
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
  expect(await page.evaluate((t) => window.sfm.play.talk(t), talk)).toBe(true);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 5000 });
  await page.keyboard.press('ArrowDown'); // highlight Green
  await expect(page.getByTestId('dialogue-choice-1')).toHaveClass(/\bon\b/);
  await page.getByTestId('dialogue-choice-2').focus(); // focus Blue
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  const flags = (await st(page)).story.flags;
  console.log('[critic2] flags after Enter on the focused Blue (Green highlighted):', flags);
  expect(flags).toContain('blue');
  expect(flags).not.toContain('green');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('pause menu: Enter on focused Quick save keeps the menu open; Space on focused Resume resumes; clicking the pause button then Enter resumes', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-new').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(12.5, 8.5);
  });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  const ids = await page.locator('[data-testid="play-menu"] button').evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.testid ?? b.textContent));
  console.log('[critic2] pause menu buttons:', ids);
  await page.getByTestId('play-quicksave').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await expect(page.getByTestId('play-menu'), 'Enter on Quick save: the menu stays').toBeVisible();
  expect(await page.getByTestId('play-quickload').isDisabled(), 'saved: Load is enabled').toBe(false);
  await page.getByTestId('play-resume').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  expect((await st(page)).paused).toBe(false);
  // Click the pause button, then Enter.
  await page.getByTestId('play-pause').click();
  await expect(page.getByTestId('play-menu')).toBeVisible();
  console.log('[critic2] focus after clicking the pause button:', await page.evaluate(() => document.activeElement?.tagName + ' ' + ((document.activeElement as HTMLElement)?.dataset?.testid ?? '')));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('play-menu'), 'Enter after clicking the pause button resumes').toHaveCount(0);
  // A switch in the menu clicked, then Enter: what happens.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.locator('label.play-option', { has: page.getByTestId('play-bob') }).click();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  console.log('[critic2] Enter on a focused switch: menu open =', await page.getByTestId('play-menu').count());
  expect(errors).toEqual([]);
});

test('score screen: Enter on the focused Quit leaves (not the main button); death screen: Enter on focused "Load your save" loads', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-new').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  // Quick save at x 14.5, die, Load (focused) + Enter.
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(14.5, 8.5);
  });
  await page.keyboard.press('F5');
  console.log('[critic2] message after F5:', await page.getByTestId('play-message').allTextContents());
  if (!(await page.evaluate(() => window.sfm.play.state()!.paused))) await page.keyboard.press('Escape');
  await page.getByTestId('play-quicksave').click();
  await page.getByTestId('play-resume').click();
  await page.evaluate(() => window.sfm.play.teleport(10.5, 8.5));
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead')).toBeVisible();
  await page.getByTestId('play-dead-load').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
  const x = (await st(page)).x;
  console.log('[critic2] x after Enter on the focused Load your save:', x);
  expect(x, 'loaded the save, not restarted').toBeCloseTo(14.5, 0);
  // Score screen: Quit focused + Enter.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(26.5, 8.5);
    p.simulate({}, 0.3);
  });
  await expect(page.getByTestId('play-done')).toBeVisible();
  await page.getByTestId('play-done-exit').focus();
  // Adapted (FXC): played from the editor (Play from Title), this button has always been "Back to the editor" (GameShell
  // exitLabel, since abfb006): it leaves to the editor, not the title screen (an exported game's says "Quit to the title
  // screen", tested in critic-shell-export). What this guards is unchanged: Enter on the focused Quit does Quit, not the
  // main button, and nothing starts after it.
  await expect(page.getByTestId('play-done-exit')).toContainText('Back to the editor');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.sfm.shell?.screen?.() ?? 'gone')).toBe('gone');
  await page.waitForTimeout(400);
  await expect(page.getByTestId('play-done')).toHaveCount(0);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(
    await page.evaluate(() => ({ screen: window.sfm.shell.screen(), playing: !!window.sfm.play.state() })),
    'Quit went back to the editor, and Enter did not also start a game',
  ).toEqual({ screen: null, playing: false });
  expect(errors).toEqual([]);
});

test('Android Back (window and focus) on a story screen that cannot be skipped: what the player sees', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  await page.evaluate(() => {
    const sfm = window.sfm;
    const a = sfm.story.addSequence('Locked', [{ title: 'L1' }, { title: 'L2' }], { skippable: false });
    sfm.story.addEvent('A', { enter: { x: 10, y: 4, w: 1, h: 10 } } as never, [{ do: 'sequence', id: a }]);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(10.5, 8.5);
    p.simulate({}, 0.2);
  });
  await expect(page.getByTestId('story-slide-title')).toHaveText('L1');
  await backAtWindow(page);
  await page.waitForTimeout(300);
  const menu = await page.getByTestId('play-menu').count();
  let covered = null as null | string;
  if (menu) {
    const box = (await page.getByTestId('play-resume').boundingBox())!;
    covered = await page.evaluate(([x, y]) => {
      const el = document.elementFromPoint(x, y) as HTMLElement | null;
      return el?.closest('[data-testid]')?.getAttribute('data-testid') ?? el?.className ?? null;
    }, [box.x + box.width / 2, box.y + box.height / 2]);
  }
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: resolve(SHOTS, 'back-on-locked-story.png') });
  console.log('[critic2] Back on a non-skippable story: menu =', menu, 'paused =', (await st(page)).paused, 'top element at Resume =', covered);
  // Tap the story to go on: then?
  await page.getByTestId('story-next').click();
  await page.getByTestId('story-next').click();
  await page.waitForTimeout(300);
  console.log('[critic2] after finishing the story: menu =', await page.getByTestId('play-menu').count(), 'paused =', (await st(page)).paused);
  expect(errors).toEqual([]);
});

test('Android Back at the focused element: document (focus on Next), pause menu (focus on Restart), dialogue (skippable)', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  const talk = await page.evaluate(() => {
    const sfm = window.sfm;
    const doc = sfm.story.addDocument('Letter', {
      title: 'Letter',
      pages: [
        { text: 'P1', image: null },
        { text: 'P2', image: null },
      ],
    });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
    const t = sfm.addDialogue('Chat', { pause: true, skippable: true });
    sfm.addLine(t, 'Hello.', { voiced: false });
    sfm.addLine(t, 'Bye.', { voiced: false });
    return t;
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await readDoc(page);
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await page.getByTestId('doc-next').focus();
  await backAtFocus(page);
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('play-menu'), 'Back at the focused Next page: no pause as well').toHaveCount(0);
  // Pause menu, focus on Restart: Back resumes.
  await backAtFocus(page);
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-restart').focus();
  await backAtFocus(page);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  expect((await st(page)).paused).toBe(false);
  // A skippable conversation, focus on its Next button: Back skips it, no pause.
  expect(await page.evaluate((t) => window.sfm.play.talk(t), talk)).toBe(true);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 5000 });
  await page.getByTestId('dialogue-next').focus();
  await backAtFocus(page);
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  // The same at window.
  expect(await page.evaluate((t) => window.sfm.play.talk(t), talk)).toBe(true);
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 5000 });
  await backAtWindow(page);
  await expect(page.getByTestId('dialogue')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const vp of [
  { width: 900, height: 500 },
  { width: 800, height: 450 },
  { width: 450, height: 800 },
]) {
  test.describe(`phone ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: vp, hasTouch: true, isMobile: true });
    test(`title layout editor ${vp.width}x${vp.height}: Done in view and tappable; Back at the focus closes it, then the options`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'on'));
      await arena(page);
      expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
      await page.getByTestId('title-options').click();
      await expect(page.getByTestId('title-options-panel')).toBeVisible();
      await page.getByTestId('play-touch-layout').scrollIntoViewIfNeeded();
      await page.getByTestId('play-touch-layout').click();
      await expect(page.getByTestId('touch-layout-editor')).toBeVisible();
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: resolve(SHOTS, `title-layout-${vp.width}x${vp.height}.png`) });
      await expect(page.getByTestId('tle-done')).toBeInViewport({ ratio: 1 });
      // Focus a slider inside the editor; Back at the focus.
      await page.getByTestId('tle-size').focus();
      console.log('[critic2] focus in the editor:', await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
      await backAtFocus(page);
      await expect(page.getByTestId('touch-layout-editor')).toHaveCount(0);
      await expect(page.getByTestId('title-options-panel')).toBeVisible();
      await backAtFocus(page);
      await expect(page.getByTestId('title-options-panel')).toHaveCount(0);
      expect(await page.evaluate(() => window.sfm.shell.screen())).toBe('title');
      // Open again and tap Done.
      await page.getByTestId('title-options').click();
      await page.getByTestId('play-touch-layout').scrollIntoViewIfNeeded();
      await page.getByTestId('play-touch-layout').click();
      await page.getByTestId('tle-done').tap();
      await expect(page.getByTestId('touch-layout-editor')).toHaveCount(0);
      await expect(page.getByTestId('title-options-panel')).toBeVisible();
      // And the pause-menu layout editor at this size: Done in view.
      await page.getByTestId('title-options-done').click();
      await page.getByTestId('title-new').click();
      await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
      await page.getByTestId('touch-pause').dispatchEvent('pointerdown');
      await expect(page.getByTestId('play-menu')).toBeVisible();
      await page.getByTestId('play-touch-layout').scrollIntoViewIfNeeded();
      await page.getByTestId('play-touch-layout').click();
      await expect(page.getByTestId('tle-done')).toBeInViewport({ ratio: 1 });
      await backAtFocus(page);
      await expect(page.getByTestId('touch-layout-editor')).toHaveCount(0);
      await expect(page.getByTestId('play-menu')).toBeVisible();
      expect(errors).toEqual([]);
    });
  });
}
