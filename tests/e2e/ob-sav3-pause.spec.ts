/**
 * SAV-3 (OLDBUG): the owner chose to pause editing during AI batches, 2026-12-07. While an AI or script
 * batch runs, "AI script working… Stop" shows; drawing is refused with a short note (not queued); the
 * owner can still pan and zoom; Stop takes back everything the batch changed; a batch that fails is
 * taken back too. Nothing the owner made before is lost.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors, dragCells } from './helpers';

const SHOTS = '.agents/oldbug/shots';

/** An AI request: draws a room at once, then waits until finish(ok); it throws when ok is false. */
async function request(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { finish: (ok: boolean) => void; done: Promise<string>; later: unknown };
    w.done = window.sfm
      .batch('AI: build a room', async (s) => {
        s.createRoom(2, 14, 6, 6);
        const ok = await new Promise<boolean>((r) => (w.finish = r));
        w.later = { drew: s.createRoom(2, 24, 6, 6), code: s.lastError()?.code ?? null };
        if (!ok) throw new Error('the AI got something wrong');
        return 'ok';
      })
      .catch((e: Error) => `error: ${e.message}`);
  });
}
const finish = async (page: Page, ok: boolean) => {
  await page.evaluate((ok) => (window as unknown as { finish: (ok: boolean) => void }).finish(ok), ok);
  return page.evaluate(() => (window as unknown as { done: Promise<string> }).done);
};
const kinds = (page: Page, cells: [number, number][]) => page.evaluate((cells) => cells.map(([x, y]) => window.sfm.getCell(x, y)?.kind), cells);

async function start(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Pause', 'empty');
    window.sfm.createRoom(30, 2, 6, 6); // the owner's work from before
    await window.sfm.save();
    window.sfm.setTool('room');
  });
}

test('a batch runs: the bar shows; drawing a room is refused with a note; pan and zoom work; Stop takes the batch back', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await request(page);
  await expect(page.getByTestId('ai-working')).toContainText('AI script working');
  await expect(page.getByTestId('ai-working')).toContainText('AI: build a room');
  // The owner tries to draw a room: nothing is drawn, and a short note says why.
  await dragCells(page, [10, 4], [18, 10]);
  await expect(page.locator('.toast', { hasText: 'was not done: "AI: build a room" is still working' })).toBeVisible();
  expect(
    await kinds(page, [
      [10, 4],
      [14, 7],
    ]),
  ).toEqual(['empty', 'empty']);
  // A paint stroke too.
  await page.evaluate(() => window.sfm.setTool('wall'));
  await dragCells(page, [10, 12], [18, 12]);
  expect(
    await kinds(page, [
      [10, 12],
      [14, 12],
    ]),
  ).toEqual(['empty', 'empty']);
  // Ctrl+Z waits too.
  await page.keyboard.press('Control+z');
  expect(
    await kinds(page, [
      [30, 2],
      [2, 14],
    ]),
  ).toEqual(['wall', 'wall']);
  // Looking around goes on: zoom with the wheel, pan with the middle button.
  const v0 = await page.evaluate(() => window.sfm.getView());
  const c = await cellPoint(page, 20, 20);
  await page.mouse.move(c.x, c.y);
  await page.mouse.wheel(0, -300);
  await expect.poll(() => page.evaluate(() => window.sfm.getView().zoom)).not.toBe(v0.zoom);
  const v1 = await page.evaluate(() => window.sfm.getView());
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(c.x + 120, c.y + 60, { steps: 6 });
  await page.mouse.up({ button: 'middle' });
  const v2 = await page.evaluate(() => window.sfm.getView());
  expect(v2.x !== v1.x || v2.y !== v1.y, 'the view moved').toBe(true);
  await page.screenshot({ path: `${SHOTS}/pause-working.png` });
  // Stop: everything the batch drew is taken back at once; the bar goes; the owner's room from before stays.
  await page.getByTestId('ai-stop').click();
  await expect(page.getByTestId('ai-working')).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: 'Stopped "AI: build a room": everything it changed was taken back.' })).toBeVisible();
  expect(
    await kinds(page, [
      [2, 14],
      [30, 2],
    ]),
  ).toEqual(['empty', 'wall']);
  // What it does after Stop is refused, and its record says it was stopped.
  expect(await finish(page, true)).toBe('ok');
  const after = await page.evaluate(() => ({
    later: (window as unknown as { later: unknown }).later,
    cell: window.sfm.getCell(2, 24)?.kind,
    rec: window.sfm.changes().at(-1),
  }));
  expect(after.later).toEqual({ drew: false, code: 'stopped' });
  expect(after.cell).toBe('empty');
  expect(after.rec).toMatchObject({ ok: false });
  // Editing works again at once.
  await page.evaluate(() => window.sfm.setTool('room'));
  await dragCells(page, [10, 4], [18, 10]);
  expect(
    await kinds(page, [
      [10, 4],
      [14, 7],
    ]),
  ).toEqual(['wall', 'floor']);
  expect(await page.evaluate(() => window.sfm.history().undo.at(-1))).toBeTruthy();
  expect(errors).toEqual([]);
});

test('a batch fails: everything it changed is taken back, the owner’s work from before stays, and the bar goes', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await request(page);
  await dragCells(page, [10, 4], [18, 10]);
  expect(await finish(page, false)).toBe('error: the AI got something wrong');
  await expect(page.getByTestId('ai-working')).toHaveCount(0);
  expect(
    await kinds(page, [
      [2, 14],
      [2, 24],
      [10, 4],
      [30, 2],
    ]),
  ).toEqual(['empty', 'empty', 'empty', 'wall']);
  expect(await page.evaluate(() => window.sfm.isDirty())).toBe(false); // as saved
  await page.keyboard.press('Control+z'); // never brings the batch's room back
  expect(await kinds(page, [[2, 14]])).toEqual(['empty']);
  await page.keyboard.press('Control+y');
  expect(await kinds(page, [[30, 2]])).toEqual(['wall']);
  expect(errors).toEqual([]);
});

test('a batch succeeds: it is one undo step, and the bar goes', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  await request(page);
  expect(await finish(page, true)).toBe('ok');
  await expect(page.getByTestId('ai-working')).toHaveCount(0);
  expect(
    await kinds(page, [
      [2, 14],
      [2, 24],
      [30, 2],
    ]),
  ).toEqual(['wall', 'wall', 'wall']);
  await page.keyboard.press('Control+z');
  expect(
    await kinds(page, [
      [2, 14],
      [2, 24],
      [30, 2],
    ]),
  ).toEqual(['empty', 'empty', 'wall']);
  expect(errors).toEqual([]);
});
