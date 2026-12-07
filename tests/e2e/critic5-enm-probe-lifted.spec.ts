/**
 * Critic 5 (enemies) probe: with friendly creatures (STY-48) in a crowd and the player walking about, the player is seen up
 * to 6 steps off the floor and then ends inside hostile enemies. What lifts the player? Logs the first moment the player is
 * off the floor, with the bodies under and around it.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.describe.configure({ timeout: 900_000 });

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
}

const ALL = ['enemy_trex', 'enemy_demon', 'enemy_hound', 'enemy_zombie', 'enemy_soldier', 'enemy_boss', 'enemy_bloater', 'enemy_skitter', 'enemy_boss_hell_beast', 'enemy_elephant', 'enemy_utahraptor', 'enemy_fantasy_troll'];

for (const [label, friendlyEvery, kinds] of [
  ['friendly every 4th of all kinds', 4, ALL],
  ['all friendly, all kinds', 1, ALL],
  ['none friendly', 0, ALL],
] as const)
  test(`lifted probe: ${label}, the player walking about`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const lines: string[] = [];
    let lifted = 0;
    const runs = 25;
    for (let run = 0; run < runs; run++) {
      const r = await page.evaluate(
        async ([kinds, friendlyEvery]) => {
          const sfm = window.sfm;
          sfm.play.stop();
          await sfm.newProject('Crowd', 'empty');
          sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 });
          sfm.placePlayerStart(18, 18, 0);
          const friends = new Set<string>();
          for (let i = 0; i < 30; i++) {
            const a = (i / 30) * Math.PI * 2;
            const d = 6 + (i % 3) * 2.5;
            const id = sfm.placeThing(Math.round(18.5 + Math.cos(a) * d), Math.round(18.5 + Math.sin(a) * d), kinds[i % kinds.length] as 'enemy_zombie', { angle: ((a * 180) / Math.PI + 180) % 360 });
            if (id && friendlyEvery && i % friendlyEvery === 0) {
              sfm.setThingProps(id, { friendly: true });
              friends.add(id);
            }
          }
          const radius: Record<string, number> = { boss: 0.62, demon: 0.36, hound: 0.32, zombie: 0.3, soldier: 0.28, bloater: 0.38, skitter: 0.3, alien: 0.27, gunner: 0.34 };
          const height: Record<string, number> = { boss: 13, demon: 7.8, hound: 3.6, zombie: 6.2, soldier: 6.4, bloater: 6.4, skitter: 3, alien: 7.4, gunner: 7 };
          for (const c of sfm.creatures()) {
            radius[c.id] = c.radius;
            height[c.id] = c.height;
          }
          await sfm.play.start();
          const p = sfm.play;
          p.holdTime(true);
          p.wakeAll();
          let prev = p.simulate({}, 0.01);
          for (let t = 0; t < 20; t += 0.05) {
            p.setCondition(100000);
            const s = p.simulate({ strafe: Math.sin(t * 0.7) > 0 ? 1 : -1, turn: 0.2, forward: Math.cos(t * 0.5) > 0 ? 0.5 : -0.5 }, 0.05);
            if (s.z > 0.3) {
              const near = s.enemies
                .filter((e) => e.mode !== 'dead' && Math.hypot(e.x - s.x, e.y - s.y) < radius[e.type] + 0.24 + 0.1)
                .map((e) => `${friends.has(e.id) ? 'FRIENDLY' : 'hostile'} ${e.type} (top ${(e.z + height[e.type]).toFixed(1)}, ${Math.hypot(e.x - s.x, e.y - s.y).toFixed(2)} away, body ${radius[e.type]}, ${e.mode})`);
              const nearBefore = prev.enemies
                .filter((e) => e.mode !== 'dead' && Math.hypot(e.x - prev.x, e.y - prev.y) < radius[e.type] + 0.24 + 0.3)
                .map((e) => `${friends.has(e.id) ? 'FRIENDLY' : 'hostile'} ${e.type} ${Math.hypot(e.x - prev.x, e.y - prev.y).toFixed(2)} away`);
              return `at ${t.toFixed(2)} s the player is at z ${s.z.toFixed(2)} (a step before ${prev.z.toFixed(2)}, moved ${Math.hypot(s.x - prev.x, s.y - prev.y).toFixed(2)}); touching: ${near.join('; ') || 'none'}; a step before, near: ${nearBefore.join('; ') || 'none'}`;
            }
            prev = s;
          }
          return null;
        },
        [kinds, friendlyEvery] as const,
      );
      if (r) {
        lifted++;
        lines.push(`run ${run}: ${r}`);
      }
    }
    console.log(`[lifted ${label}] ${lifted} of ${runs} runs\n  ${lines.join('\n  ')}`);
    expect(errors).toEqual([]);
  });
