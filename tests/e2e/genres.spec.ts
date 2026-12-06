/**
 * Genre templates: six small games ready to play (horror, classic shooter, military,
 * sci-fi, fantasy, survival). Each is offered in New project, passes the map checker,
 * and can be played from the start through the red-key door to the exit.
 */
import { expect, test } from '@playwright/test';
import { collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';
const GENRES = ['horror', 'classic', 'military', 'scifi', 'fantasy', 'survival'] as const;

test('New project offers the genre games', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await expect(page.getByTestId('new-project-dialog')).toBeVisible();
  await expect(page.getByTestId('template-games')).toBeVisible();
  for (const g of GENRES) await expect(page.getByTestId(`template-${g}`)).toBeVisible();
  await page.getByTestId('template-horror').click();
  await page.getByTestId('new-project-dialog').screenshot({ path: `${SHOTS}/g-new-project.png` });
  await page
    .getByTestId('new-project-dialog')
    .getByRole('button', { name: /Create project/ })
    .click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.problems())).toEqual([]);
  expect(await page.evaluate(() => window.sfm.gameSettings().hands.sleeve)).toBe('white');
  expect(errors).toEqual([]);
});

for (const genre of GENRES) {
  test(`genre game "${genre}": no problems, and it plays from the start through the red door to the exit`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async (g) => {
      await window.sfm.newProject(`Game ${g}`, g as 'horror');
    }, genre);
    await expect(page.getByTestId('editor')).toBeVisible();
    expect(await page.evaluate(() => window.sfm.problems().map((p) => `${p.severity}: ${p.message}`))).toEqual([]);
    await page.screenshot({ path: `${SHOTS}/g-${genre}-editor.png` });

    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('play-view')).toBeVisible();
    // A look into the big middle room from its door.
    await page.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(19.5, 22.5);
      p.face(0, 0);
      p.simulate({}, 0.2);
    });
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${SHOTS}/g-${genre}-game.png` });
    const result = await page.evaluate(() => {
      const sfm = window.sfm;
      const p = sfm.play;
      p.holdTime(true);
      const things = sfm.getLevel()!.floors[0].things;
      const key = things.find((t) => t.type === 'key_red')!;
      const exit = things.find((t) => t.type === 'exit')!;
      let s = p.simulate({}, 0.3);
      const start = { x: s.x, y: s.y, weapon: s.weapon, enemies: s.enemies.length };
      // Pick up the red key, then open the red-key door from the hall and walk through.
      p.setCondition(200, 200);
      p.teleport(key.x, key.y);
      s = p.simulate({}, 0.1);
      const hasKey = s.keys.includes('red');
      p.teleport(35.5, 22.5);
      p.face(0, 0);
      p.use(0.05);
      p.setCondition(200, 200);
      s = p.simulate({}, 1.2);
      s = p.simulate({ forward: 1 }, 0.9);
      const through = s.x > 36.6;
      p.setCondition(200, 200);
      p.teleport(exit.x, exit.y);
      s = p.simulate({}, 0.1);
      return { start, hasKey, through, finished: s.finished };
    });
    expect(result.hasKey).toBe(true);
    expect(result.through).toBe(true);
    expect(result.finished).toBe(true);
    expect(result.start.enemies).toBeGreaterThanOrEqual(4);
    expect(errors).toEqual([]);
  });
}
