/**
 * Critic 5 (enemies) probe for the round-4 "straight" rule (enemies.ts: seen through a window, with a wall at knee height
 * between, an enemy goes by the map rather than straight into the wall). The builders' test (a zombie goes round by the
 * doorway within 40 s) passes with the rule taken out, so this measures what it changes: how long walkers spend pressed
 * against the wall under the window, and how soon they reach the player by the doorway.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.describe.configure({ timeout: 600_000 });

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
}

const KINDS = ['enemy_zombie', 'enemy_demon', 'enemy_hound', 'enemy_boss', 'enemy_wolf', 'enemy_fantasy_orc', 'enemy_velociraptor', 'enemy_fantasy_troll'];

test('straight probe: walkers that see the player through a window, with a doorway further along, go by the doorway', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const rows: string[] = [];
  const slow: string[] = [];
  for (const type of KINDS)
    for (const size of ['large', 'small'] as const) {
      const r = await page.evaluate(
        async ([type, size]) => {
          const sfm = window.sfm;
          sfm.play.stop();
          await sfm.newProject('Window chase', 'empty');
          // As the builders' test: rooms sharing the wall x 12, a window at (12, 4), a doorway at (12, 12); rooms 24 high.
          sfm.createRoom(4, 2, 9, 12, { roomHeight: 24 });
          sfm.createRoom(12, 2, 9, 12, { roomHeight: 24 });
          sfm.placeWindow(12, 4, size);
          sfm.paint([{ x: 12, y: 12 }], 'floor');
          sfm.placePlayerStart(9, 4, 0);
          sfm.placeThing(16, 4, type as 'enemy_zombie', { angle: 180 });
          await sfm.play.start();
          const p = sfm.play;
          p.holdTime(true);
          p.wakeAll();
          let atWall = 0;
          let reached = -1;
          let sawAt = -1;
          for (let t = 0; t < 40 && reached < 0; t += 0.1) {
            p.setCondition(100000);
            const s = p.simulate({}, 0.1);
            const e = s.enemies[0];
            if (e.sees && sawAt < 0) sawAt = t;
            if (e.x < 14 && e.y < 7) atWall += 0.1;
            if (Math.hypot(e.x - s.x, e.y - s.y) < 2.5 || e.x < 12) reached = t;
          }
          return { atWall: +atWall.toFixed(1), reached: +reached.toFixed(1), sawAt: +sawAt.toFixed(1) };
        },
        [type, size] as const,
      );
      rows.push(`${type} ${size}: saw at ${r.sawAt} s, pressed at the window wall ${r.atWall} s, through the doorway at ${r.reached} s`);
      if (r.reached < 0 || r.atWall > 2) slow.push(`${type} ${size}: ${r.atWall} s at the wall, reached ${r.reached}`);
    }
  console.log(`[straight]\n  ${rows.join('\n  ')}`);
  expect(slow, 'walkers that stood at the wall under the window for over 2 s, or never came round').toEqual([]);
  expect(errors).toEqual([]);
});
