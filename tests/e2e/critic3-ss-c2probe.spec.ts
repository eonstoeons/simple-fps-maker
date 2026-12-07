/**
 * Critic 2 (shell): probes by hand, as a player. Exploratory: each test asserts what a player should get; failures are
 * findings, written up in the report.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { collectErrors } from './helpers';

const SHOTS = resolve('.agents/critic3-ss/shots');
const PAD = { a: 0, b: 1, x: 2, y: 3, back: 8, start: 9, up: 12, down: 13, left: 14, right: 15 } as const;

async function fakePad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pad = {
      id: 'Critic Pad (STANDARD GAMEPAD)',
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

async function tap(page: Page, button: number, hold = 150): Promise<void> {
  const set = (on: boolean) =>
    page.evaluate(
      ([b, on]) => ((window as unknown as { __pad: { buttons: unknown[] } }).__pad.buttons[b as number] = { pressed: on, touched: on, value: on ? 1 : 0 }),
      [button, on] as const,
    );
  await set(true);
  await page.waitForTimeout(hold);
  await set(false);
  await page.waitForTimeout(250);
}

async function arena(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Probe', 'empty');
    sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(26, 8, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

const menuCount = (page: Page) => page.getByTestId('play-menu').count();
const line = (page: Page) => page.evaluate(() => window.sfm.play.dialogue()?.line.text ?? null);

test('pad: a conversation inside a cutscene that cannot be skipped: A goes on line by line', async ({ page }) => {
  const errors = collectErrors(page);
  await fakePad(page);
  await arena(page);
  const cut = await page.evaluate(() => {
    const sfm = window.sfm;
    const talk = sfm.addDialogue('In the scene', { pause: true, skippable: false });
    sfm.addLine(talk, 'Scene line one.', { voiced: false });
    sfm.addLine(talk, 'Scene line two.', { voiced: false });
    return sfm.story.addCutscene('Talky scene', [{ do: 'dialogue', id: talk }, { do: 'wait', seconds: 0.2 }] as never, false);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  expect(await page.evaluate((c) => window.sfm.play.playCutscene(c), cut)).toBe(true);
  await expect(page.getByTestId('cutscene')).toBeVisible();
  await expect.poll(() => line(page)).toBe('Scene line one.');
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 5000 });
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: resolve(SHOTS, 'cutscene-dialogue.png') });
  await tap(page, PAD.a);
  await tap(page, PAD.a);
  await tap(page, PAD.a);
  const after = { line: await line(page), cutscene: await page.getByTestId('cutscene').count(), menu: await menuCount(page) };
  console.log('[critic2] after 3x A in a non-skippable cutscene conversation:', JSON.stringify(after));
  expect(after.line, 'A goes on through the conversation in the cutscene').not.toBe('Scene line one.');
  expect(errors).toEqual([]);
});

test('keyboard comparison: the same conversation inside a cutscene: Enter goes on', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page);
  const cut = await page.evaluate(() => {
    const sfm = window.sfm;
    const talk = sfm.addDialogue('In the scene', { pause: true, skippable: false });
    sfm.addLine(talk, 'Scene line one.', { voiced: false });
    sfm.addLine(talk, 'Scene line two.', { voiced: false });
    return sfm.story.addCutscene('Talky scene', [{ do: 'dialogue', id: talk }, { do: 'wait', seconds: 0.2 }] as never, false);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  expect(await page.evaluate((c) => window.sfm.play.playCutscene(c), cut)).toBe(true);
  await expect.poll(() => line(page)).toBe('Scene line one.');
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 5000 });
  await page.keyboard.press('Enter');
  await expect.poll(() => line(page)).toBe('Scene line two.');
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 5000 });
  await page.keyboard.press('Enter');
  await expect.poll(() => line(page)).toBeNull();
  await expect(page.getByTestId('cutscene')).toHaveCount(0, { timeout: 5000 });
  expect(errors).toEqual([]);
});

test('pad: a document shown by a cutscene that cannot be skipped: B (or A) closes it', async ({ page }) => {
  const errors = collectErrors(page);
  await fakePad(page);
  await arena(page);
  const cut = await page.evaluate(() => {
    const sfm = window.sfm;
    const doc = sfm.story.addDocument('Orders', { title: 'Orders', text: 'Read this.' });
    return sfm.story.addCutscene('Orders scene', [{ do: 'document', id: doc }, { do: 'wait', seconds: 0.3 }] as never, false);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  expect(await page.evaluate((c) => window.sfm.play.playCutscene(c), cut)).toBe(true);
  await expect(page.getByTestId('doc-reader')).toBeVisible();
  await tap(page, PAD.b);
  await tap(page, PAD.a);
  const after = { doc: await page.getByTestId('doc-reader').count(), cutscene: await page.getByTestId('cutscene').count(), menu: await menuCount(page) };
  console.log('[critic2] after B, A on a document from a non-skippable cutscene:', JSON.stringify(after));
  expect(after.doc, 'the document closed with the controller').toBe(0);
  expect(errors).toEqual([]);
});

test('pad: a story screen shown by a cutscene that cannot be skipped: A goes on', async ({ page }) => {
  const errors = collectErrors(page);
  await fakePad(page);
  await arena(page);
  const cut = await page.evaluate(() => {
    const sfm = window.sfm;
    const seq = sfm.story.addSequence('Flash', [{ title: 'Flash one' }, { title: 'Flash two' }], { skippable: false });
    return sfm.story.addCutscene('Flash scene', [{ do: 'sequence', id: seq }, { do: 'wait', seconds: 0.3 }] as never, false);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  expect(await page.evaluate((c) => window.sfm.play.playCutscene(c), cut)).toBe(true);
  await expect(page.getByTestId('story-slide-title')).toHaveText('Flash one');
  await tap(page, PAD.a);
  await tap(page, PAD.a);
  await tap(page, PAD.a);
  const after = { story: await page.getByTestId('story-sequence').count(), title: await page.getByTestId('story-slide-title').allTextContents() };
  console.log('[critic2] after 3x A on a story screen from a non-skippable cutscene:', JSON.stringify(after));
  expect(after.story, 'the story screen went on with A').toBe(0);
  expect(errors).toEqual([]);
});

test('pad: a conversation inside a cutscene that CAN be skipped: what does A do (keyboard Enter goes on one line)', async ({ page }) => {
  const errors = collectErrors(page);
  await fakePad(page);
  await arena(page);
  const cut = await page.evaluate(() => {
    const sfm = window.sfm;
    const talk = sfm.addDialogue('In the scene', { pause: true, skippable: false });
    sfm.addLine(talk, 'Scene line one.', { voiced: false });
    sfm.addLine(talk, 'Scene line two.', { voiced: false });
    return sfm.story.addCutscene('Talky scene', [{ do: 'dialogue', id: talk }, { do: 'wait', seconds: 5 }] as never, true);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  expect(await page.evaluate((c) => window.sfm.play.playCutscene(c), cut)).toBe(true);
  await expect.poll(() => line(page)).toBe('Scene line one.');
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 5000 });
  await tap(page, PAD.a);
  const after = { line: await line(page), cutscene: await page.getByTestId('cutscene').count() };
  console.log('[critic2] one A on a conversation inside a skippable cutscene:', JSON.stringify(after));
  expect(errors).toEqual([]);
});
