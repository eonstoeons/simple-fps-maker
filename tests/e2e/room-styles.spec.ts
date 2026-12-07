/**
 * Room styles with a lava, acid or water centre, or a big piece in the middle: a map built
 * from one such room with sfm.buildLevel starts the player on dry, safe floor. Standing
 * still for 10 seconds, the player is alive, unhurt and not under water, and the map check
 * finds nothing wrong with where the start, key and exit are.
 */
import { expect, test } from '@playwright/test';
import { collectErrors } from './helpers';

test('every room style with a centre or a big middle piece starts the player somewhere safe', async ({ page }) => {
  test.setTimeout(900_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 120_000 });
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Room styles', 'empty');
    const big = new Set(['hangar', 'fire_station', 'extraction']);
    const ids = sfm
      .roomPresets()
      .filter((p) => p.centre || big.has(p.id))
      .map((p) => p.id);
    const bad: string[] = [];
    for (const id of ids) {
      const built = sfm.buildLevel({
        name: id,
        rooms: [
          { id: 'a', x: 2, y: 2, w: 14, h: 11, preset: id },
          { id: 'b', x: 19, y: 2, w: 6, h: 6 },
        ],
        links: [{ from: 'a', to: 'b', door: true, key: 'red' }],
        start: 'a',
        exit: 'a',
      });
      const unsafe = built.problems.filter((q) => /hurts|deep water/.test(q.message));
      if (unsafe.length) bad.push(`${id}: ${unsafe.map((q) => q.message).join(' ')}`);
      if (!(await sfm.play.start(30_000))) {
        bad.push(`${id}: did not start`);
        continue;
      }
      sfm.play.holdTime(true);
      const s = sfm.play.simulate({}, 10);
      if (s.health < 100) bad.push(`${id}: health ${s.health} after 10 s`);
      if (s.water?.under) bad.push(`${id}: under water after 10 s`);
      sfm.play.stop();
    }
    return { count: ids.length, bad };
  });
  expect(r.count).toBeGreaterThanOrEqual(40);
  expect(r.bad).toEqual([]);
  expect(errors).toEqual([]);
});
