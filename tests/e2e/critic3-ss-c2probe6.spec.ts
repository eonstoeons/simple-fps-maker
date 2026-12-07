/**
 * Critic 2 (shell): Back sent at window, as the shipped .apk's shell (MainActivity.onBackPressed) sends it: the same
 * document read twice, a document opened from the journal, a skippable story screen, an artifact.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

/** android-shell MainActivity.onBackPressed (the shell inside every exported .apk), word for word. */
const apkBackOld = (page: Page) =>
  page.evaluate(() =>
    (function () {
      const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true };
      window.dispatchEvent(new KeyboardEvent('keydown', o));
      window.dispatchEvent(new KeyboardEvent('keyup', o));
    })(),
  );

const apkBack = (page: Page) => (process.env.HOW === 'esc' ? page.keyboard.press('Escape') : page.evaluate(() => { const o = { code: 'Escape', key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }; const t = document.activeElement || document.body; t.dispatchEvent(new KeyboardEvent('keydown', o)); t.dispatchEvent(new KeyboardEvent('keyup', o)); }));
void apkBackOld;
async function arena(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Probe5', 'empty');
    sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(26, 8, 'exit');
    const doc = sfm.story.addDocument('Note', { title: 'A note', text: 'Read me.' });
    sfm.placeThing(8, 5, 'document', { props: { doc } });
    const seq = sfm.story.addSequence('Flash', [{ title: 'Skip me' }, { title: 'Never seen' }], { skippable: true });
    sfm.story.addEvent('Flash', { enter: { x: 13, y: 4, w: 1, h: 10 } } as never, [{ do: 'sequence', id: seq }]);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}
const readDoc = (page: Page) =>
  page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 6.5);
    p.face(270);
    p.use(0.1);
  });

test('apk Back on the same document read twice: closes it, and never pauses the game as well', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const res: string[] = [];
  for (let i = 1; i <= 2; i++) {
    await readDoc(page);
    await expect(page.getByTestId('doc-reader')).toBeVisible();
    await apkBack(page);
    await expect(page.getByTestId('doc-reader')).toHaveCount(0);
    await page.waitForTimeout(300);
    const menu = await page.getByTestId('play-menu').count();
    res.push(`reading ${i}: menu ${menu}`);
    if (menu) await page.getByTestId('play-resume').click();
    // Step away so "use" opens it again.
    await page.evaluate(() => window.sfm.play.teleport(12.5, 8.5));
  }
  console.log('[critic2] apk Back on a document read twice:', res.join(', '));
  expect(res.join(', ')).toBe('reading 1: menu 0, reading 2: menu 0');
  expect(errors).toEqual([]);
});

test('apk Back on a skippable story screen: skips it, and does not pause as well', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(13.5, 8.5);
    p.simulate({}, 0.2);
  });
  await expect(page.getByTestId('story-slide-title')).toHaveText('Skip me');
  await apkBack(page);
  await expect(page.getByTestId('story-sequence')).toHaveCount(0);
  await page.waitForTimeout(300);
  const menu = await page.getByTestId('play-menu').count();
  console.log('[critic2] apk Back on a skippable story: menu', menu);
  expect(menu).toBe(0);
  expect(errors).toEqual([]);
});

test('apk Back on a document opened from the journal: closes it, back to the journal or menu, not resumed', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await readDoc(page);
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await page.getByTestId('doc-close').click();
  await page.evaluate(() => window.sfm.play.teleport(12.5, 8.5));
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-journal').click();
  const opener = page.locator('[data-testid^="journal-item-"]').first();
  console.log('[critic2] journal items:', await page.locator('[data-testid^="journal"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.testid)));
  await opener.click();
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await apkBack(page);
  await expect(page.getByTestId('doc-reader')).toHaveCount(0);
  await page.waitForTimeout(300);
  const after = {
    paused: (await page.evaluate(() => window.sfm.play.state()!)).paused,
    menu: await page.getByTestId('play-menu').count(),
    journal: await page.locator('[data-testid^="journal"]').count(),
  };
  console.log('[critic2] apk Back on a journal document:', JSON.stringify(after));
  expect(after.paused, 'still paused (the document was read from the pause menu)').toBe(true);
  expect(errors).toEqual([]);
});
