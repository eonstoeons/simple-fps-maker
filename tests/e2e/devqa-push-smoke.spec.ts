/**
 * DEVQA push smoke (the coordinator's push gate, 2026-12-08 12:2x): one short walk through the core of the app on the
 * built app. Open the editor, draw a room with the mouse, place a start and an enemy, undo and redo, save, reload,
 * play for about a second, leave the game, export the game. Run by .agents/devqa/push-smoke.sh inside the checkpoint.
 */
import { expect, test } from '@playwright/test';
import { cell, clickCell, collectErrors, dragCells, newProject, openTab } from './helpers';

// Step times (seconds since this file loaded in the worker, so the browser start counts too), printed for the gate's log:
// which step is slow, if one is.
const T0 = Date.now();
const mark = (step: string) => console.log(`[smoke] ${step} ${((Date.now() - T0) / 1000).toFixed(1)}s`);

test('push smoke: draw, place, undo, save, reload, play, export', async ({ page }) => {
  test.setTimeout(170_000);
  console.log(`[smoke] test body began ${new Date().toISOString()}`);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  mark('home shown');
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await newProject(page, 'Push Smoke', 'empty');
  mark('editor open');

  // A room with the Room tool.
  await page.keyboard.press('r');
  await dragCells(page, [10, 10], [22, 18]);
  expect((await cell(page, 15, 14))!.kind).toBe('floor');
  expect((await cell(page, 10, 10))!.kind).toBe('wall');

  // A player start, then an enemy from the Creatures tab at the far end of the room.
  await page.keyboard.press('p');
  await clickCell(page, 12, 12);
  await openTab(page, 'enemies');
  await page.getByTestId('thing-enemy_zombie').click();
  await clickCell(page, 20, 16);
  const foes = () => page.evaluate(() => window.sfm.getLevel()!.floors[0].things.filter((t) => t.type.startsWith('enemy_')).length);
  expect(await foes()).toBe(1);
  mark('room, start and enemy placed');

  // Undo takes the enemy away, redo puts it back.
  await page.keyboard.press('Control+z');
  expect(await foes()).toBe(0);
  await page.keyboard.press('Control+y');
  expect(await foes()).toBe(1);

  // Save, reload: everything is still there.
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  mark('saved');
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect((await cell(page, 15, 14))!.kind).toBe('floor');
  expect(await foes()).toBe(1);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.some((t) => t.type === 'player_start'))).toBe(true);
  mark('reloaded');

  // Play for about a second: the game runs frames and draws the room.
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(30);
  const look = await page.evaluate(() => window.sfm.play.sample());
  expect(look.coverage).toBeGreaterThan(0.5);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();
  await expect(page.getByTestId('play-view')).toBeHidden();
  mark('played and left');

  // Export the game (the map has no exit: exported anyway, with the map listed as stuck).
  const out = await page.evaluate(async () => {
    const r = (await window.sfm.exportGame({})) as unknown as { bytes: number } | null;
    return { bytes: r?.bytes ?? 0, err: window.sfm.lastError()?.message ?? null };
  });
  mark(`exported (${out.bytes} bytes)`);
  expect(out.bytes, `the game exports (${out.err})`).toBeGreaterThan(100_000);
  expect(errors, 'no page errors').toEqual([]);
  // (push-smoke.sh reads this line: every check passed, so a slow browser shutdown after it is not the app's fault.)
  mark('all checks passed');
});
