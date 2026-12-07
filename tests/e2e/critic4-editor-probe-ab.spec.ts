/** Critic 4 (editor): one screenshot of Floor 2 over a busy ground floor, for the blind A/B of the floor-below view. */
import { expect, test } from '@playwright/test';

test('AB floor 2 over a ground floor with stairs', async ({ page }) => {
  const out = process.env.AB_SHOT ?? '.agents/critic4-editor/shots/ab-tmp.png';
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('AB', 'empty');
    sfm.createRoom(2, 2, 16, 12);
    sfm.createRoom(17, 4, 12, 16);
    sfm.createRoom(4, 16, 10, 8);
    sfm.connect({ x: 10, y: 13 }, { x: 10, y: 16 });
    sfm.connect({ x: 17, y: 8 }, { x: 18, y: 8 });
    sfm.createStairs({ x: 20, y: 14 }, { x: 22, y: 14 });
    sfm.addFloor('top');
    sfm.switchFloor(1);
    sfm.createRoom(2, 2, 16, 12);
    sfm.createRoom(17, 2, 8, 8);
    sfm.connect({ x: 17, y: 5 }, { x: 18, y: 5 });
    sfm.switchFloor(0);
    sfm.createStairs({ x: 4, y: 9 }, { x: 15, y: 9 }, { direction: 'next-floor' });
    sfm.placePlayerStart(4, 5, 0);
    sfm.switchFloor(1);
    sfm.setView({ zoom: 22, x: 30, y: 20 });
  });
  await page.waitForTimeout(400);
  await page.getByTestId('map-canvas').screenshot({ path: out });
});
