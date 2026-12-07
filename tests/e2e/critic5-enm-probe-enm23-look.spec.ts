/**
 * Critic 5 (enemies) probe for ENM-23: what the player sees. The Warlord (13 steps) in an 8-step room and in a 14-step room,
 * and the map check's words in each. Screenshots in .agents/critic5-enm/shots/.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
}

for (const room of [8, 14])
  test(`ENM-23 look: the Warlord in a ${room}-step room`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const said = await page.evaluate(async (room) => {
      const sfm = window.sfm;
      await sfm.newProject('Warlord', 'empty');
      sfm.createRoom(2, 2, 24, 12, { roomHeight: room });
      sfm.placePlayerStart(4, 8, 0);
      const id = sfm.placeThing(16, 8, 'enemy_boss', { angle: 180 })!;
      return sfm.problems().find((p) => p.id === `enemy-too-tall:${id}`) ?? null;
    }, room);
    console.log(`[ENM-23 look ${room}] map check:`, JSON.stringify(said));
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.face(0, 0.25);
      p.simulate({}, 0.1);
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `.agents/critic5-enm/shots/enm23-warlord-room-${room}.png` });
    if (room === 8) expect(said?.message).toBe('A Warlord is 13 steps tall, but its room is only 8 steps high.');
    else expect(said).toBeNull();
    expect(errors).toEqual([]);
  });
