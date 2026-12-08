/**
 * QGN-4: sfm.play.stop() and a new start straight after it, with no frame between them (as a script does):
 * the new game, or the title screen, shows; not the last game's screens.
 */
import { expect, test } from '@playwright/test';

test('a start straight after sfm.play.stop() starts afresh', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate(async () => {
    await window.sfm.newProject('Again', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const out: Record<string, unknown> = {};
    await sfm.play.start();
    sfm.play.stop();
    out.titleAfterPlay = [await sfm.play.startGame('maps'), sfm.shell.screen()];
    sfm.play.stop();
    out.playAfterTitle = await sfm.play.start();
    // The game that runs is the new one: its clock can be held.
    try {
      sfm.play.holdTime(true);
      out.running = true;
    } catch (e) {
      out.running = String(e);
    }
    sfm.play.stop();
    out.testAfterPlay = [await sfm.play.testMultiplayer({ mode: 'coop', bots: 1 }), sfm.shell.screen()];
    sfm.play.stop();
    out.titleAfterTest = [await sfm.play.startGame('maps'), sfm.shell.screen()];
    sfm.play.stop();
    out.gone = [sfm.play.state(), sfm.shell.screen()];
    return out;
  });
  expect(r).toEqual({
    titleAfterPlay: [true, 'title'],
    playAfterTitle: true,
    running: true,
    testAfterPlay: [true, 'multiplayer'],
    titleAfterTest: [true, 'title'],
    gone: [null, null],
  });
  expect(errors).toEqual([]);
});
