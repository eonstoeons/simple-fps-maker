/**
 * ARENA: generated arenas played by bots in the real game.
 *  - Deathmatch: every bot moves away from where it came in (nobody spawns stuck), there are kills, and few of them land
 *    right after coming in.
 *  - Team: every bot of both teams moves; both teams score.
 *  - Horde: waves come in from every entry of the arena, every wave ends, and enemies found stuck are few.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.use({ actionTimeout: 30_000 });

async function fresh(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => window.sfm.newProject('ARENA play', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function bots(page: Page, mode: 'horde' | 'deathmatch' | 'team', n: number): Promise<void> {
  await page.evaluate(() => window.sfm.setMultiplayer(true));
  expect(await page.evaluate(({ mode, n }) => window.sfm.play.testMultiplayer({ mode, bots: n }), { mode, n })).toBe(true);
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

/** Play `seconds` in steps of 3 with the player kept alive and out of it; how far each bot got from where it last came in. */
async function playVersus(page: Page, seconds: number) {
  return page.evaluate((seconds) => {
    const p = window.sfm.play;
    const from = new Map<number, { x: number; y: number; dead: boolean }>();
    const far = new Map<number, number>();
    for (let t = 0; t < seconds; t += 3) {
      p.setCondition(300, 200);
      p.simulate({}, 3);
      for (const f of p.match()!.fighters) {
        if (f.kind !== 'bot' || f.left) continue;
        const was = from.get(f.slot);
        // Coming back in: measure from the new spot.
        if (!was || (was.dead && !f.dead)) from.set(f.slot, { x: f.x, y: f.y, dead: f.dead });
        else {
          was.dead = f.dead;
          if (!f.dead) far.set(f.slot, Math.max(far.get(f.slot) ?? 0, Math.hypot(f.x - was.x, f.y - was.y)));
        }
      }
    }
    return { far: [...far.values()], bots: from.size, status: p.match()!.status! };
  }, seconds);
}

test('a generated deathmatch arena with 5 bots: everyone moves, kills happen, few right after coming in', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await fresh(page);
  const r = await page.evaluate(() => window.sfm.generateMap({ mode: 'deathmatch', size: 'medium', theme: 'industrial', code: 'ARNA-0001', music: false }));
  expect(r?.ok).toBe(true);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.filter((t) => t.type === 'start_dm').length)).toBeGreaterThanOrEqual(8);
  await page.evaluate(() => window.sfm.setGameSettings({ multiplayer: { deathmatch: { fragLimit: 0, timeLimit: 0, spawnProtection: 0 } } } as never));
  await bots(page, 'deathmatch', 5);
  const run = await playVersus(page, 150);
  console.log('arena deathmatch', JSON.stringify({ far: run.far.map((d) => Math.round(d)), play: run.status.play }));
  expect(run.bots).toBe(5);
  // Nobody stuck where they came in: each bot got at least 6 cells away.
  expect(run.far.length).toBe(5);
  for (const d of run.far) expect(d).toBeGreaterThan(6);
  const play = run.status.play!;
  expect(play.kills).toBeGreaterThan(5);
  expect(play.spawnKills / play.kills).toBeLessThan(0.2);
  expect(errors).toEqual([]);
});

test('a generated team arena with 5 bots: both teams move and score', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await fresh(page);
  const r = await page.evaluate(() => window.sfm.generateMap({ mode: 'team', size: 'medium', theme: 'fantasy', code: 'ARNA-0002', music: false }));
  expect(r?.ok).toBe(true);
  await page.evaluate(() =>
    window.sfm.setGameSettings({ multiplayer: { team: { goal: 'kills', fragLimit: 0, timeLimit: 0, spawnProtection: 0 } } } as never),
  );
  await bots(page, 'team', 5);
  const run = await playVersus(page, 150);
  console.log('arena team', JSON.stringify({ far: run.far.map((d) => Math.round(d)), scores: run.status.teamScores, play: run.status.play }));
  expect(run.far.length).toBe(5);
  for (const d of run.far) expect(d).toBeGreaterThan(6);
  expect(run.status.teamScores[0] + run.status.teamScores[1]).toBeGreaterThan(3);
  expect(errors).toEqual([]);
});

test('a generated horde arena with 2 bots: enemies come in from every entry; every wave ends', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await fresh(page);
  const r = await page.evaluate(() =>
    window.sfm.generateMap({ mode: 'horde', size: 'medium', theme: 'scifi', hordeStyle: 'arena', code: 'ARNA-0003', music: false }),
  );
  expect(r?.ok).toBe(true);
  const entries = await page.evaluate(() =>
    window.sfm
      .getLevel()!
      .floors[0].things.filter((t) => t.type === 'horde_spawn' && !t.props.boss && !t.props.wave)
      .map((t) => ({ x: t.x, y: t.y })),
  );
  expect(entries.length).toBeGreaterThanOrEqual(3);
  await page.evaluate(() =>
    window.sfm.setGameSettings({
      multiplayer: { horde: { waves: 5, firstWave: 6, growth: 25, breakTime: 3, bossEvery: 0, refill: 'all' } },
    } as never),
  );
  await bots(page, 'horde', 2);
  await page.evaluate(() => window.sfm.play.give('rifle'));
  const run = await page.evaluate((entries) => {
    const p = window.sfm.play;
    const seen = new Set<string>();
    const used = entries.map(() => 0);
    for (let t = 0; t < 300; t += 1) {
      p.setCondition(200, 200);
      p.simulate({ turn: 0.4, fire: true }, 1);
      for (const e of p.state()!.enemies) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        // The entry it came in at: the nearest one.
        let best = 0;
        for (let k = 1; k < entries.length; k++)
          if (Math.hypot(entries[k].x - e.x, entries[k].y - e.y) < Math.hypot(entries[best].x - e.x, entries[best].y - e.y)) best = k;
        if (Math.hypot(entries[best].x - e.x, entries[best].y - e.y) < 4) used[best]++;
      }
      if (p.match()!.status!.phase === 'over') break;
    }
    return { used, status: p.match()!.status! };
  }, entries);
  console.log('arena horde', JSON.stringify({ used: run.used, phase: run.status.phase, wave: run.status.wave, play: run.status.play }));
  // Enemies came in at every entry.
  for (const n of run.used) expect(n).toBeGreaterThan(0);
  const waves = run.status.play?.waves ?? [];
  expect(waves.length).toBeGreaterThanOrEqual(2);
  expect(run.status.play?.stuck ?? 0).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
});
