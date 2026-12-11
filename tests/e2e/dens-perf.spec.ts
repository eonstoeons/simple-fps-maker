/**
 * DENS (owner spec 2.C, 10): the frame rate in the real game with every enemy awake, on a Huge Insane map at Normal
 * (the heaviest map before the density setting) and at Heavy. Each map is played in real time with every enemy
 * chasing the player (kept alive), and the browser's frames counted for 8 seconds. Writes the numbers to
 * .agents/dens/perf.json; it fails only when a map cannot be made or played (the coordinator's bar, about 50 frames a
 * second, is judged from the numbers).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

test.use({ actionTimeout: 60_000 });

async function measure(page: Page, enemyDensity: string, code: string) {
  await page.goto('/');
  // The second run reopens the first run's project (Settings: reopen last, on by default): either screen is a start.
  await expect(page.getByTestId('home').or(page.getByTestId('editor')).first()).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('DENS perf', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  const r = await page.evaluate(
    ({ enemyDensity, code }) =>
      window.sfm.generateMap({ mode: 'campaign', size: 'huge', difficulty: 'insane', theme: 'military', code, music: false, enemyDensity } as never),
    { enemyDensity, code },
  );
  expect(r?.ok, JSON.stringify(r?.failures)).toBe(true);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.setCondition(300, 200);
    window.sfm.play.wakeAll();
  });
  // Let them come, then count the frames (the player kept alive meanwhile).
  await page.waitForTimeout(3000);
  const live = await page.evaluate(
    () =>
      new Promise<{ fps: number; worstMs: number; slow: number; enemies: number; awake: number }>((done) => {
        const keep = setInterval(() => window.sfm.play.setCondition(300, 200), 500);
        let n = 0;
        let slow = 0;
        let worst = 0;
        let last = performance.now();
        const t0 = last;
        const tick = (t: number) => {
          n++;
          worst = Math.max(worst, t - last);
          if (t - last > 25) slow++;
          last = t;
          if (t - t0 < 8000) requestAnimationFrame(tick);
          else {
            clearInterval(keep);
            const s = window.sfm.play.state()!;
            const alive = s.enemies.filter((e) => e.health > 0);
            done({ fps: Math.round((n * 10000) / (t - t0)) / 10, worstMs: Math.round(worst), slow, enemies: alive.length, awake: alive.length });
          }
        };
        requestAnimationFrame(tick);
      }),
  );
  // The game's own work for 2 seconds of game time, run at once (no drawing in between): milliseconds per game second.
  const sim = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.setCondition(300, 200);
    const t0 = performance.now();
    p.simulate({}, 2);
    return Math.round((performance.now() - t0) / 2);
  });
  const counted = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    return {
      things: l.floors.reduce((n, f) => n + f.things.length, 0),
      foes: l.floors.reduce((n, f) => n + f.things.filter((t) => t.type.startsWith('enemy_')).length, 0),
    };
  });
  return { ...live, simMsPerGameSecond: sim, ...counted, summary: r?.summary ?? null };
}

test('frame rate with every enemy awake: Huge Insane at Normal and at Heavy', async ({ page }) => {
  test.setTimeout(480_000);
  const out: Record<string, unknown> = {};
  for (const d of ['normal', 'heavy', 'normal']) out[`${d}${out[d] ? '-again' : ''}`] = await measure(page, d, 'DPRF-0001');
  mkdirSync('.agents/dens', { recursive: true });
  writeFileSync('.agents/dens/perf.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
});
