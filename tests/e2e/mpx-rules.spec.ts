/**
 * NET builder (the owner's request): match rules for deathmatch and horde, played with bots on this computer (the game's
 * clock held, so game time runs only when the test says). Play to score, No limit (the host ends it from the pause
 * menu), a time limit, waves and Endless, refill between waves, and spawn protection.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const info = (page: Page) => page.evaluate(() => window.sfm.play.match()!);
const status = async (page: Page) => (await info(page)).status!;

/** A big room with four deathmatch starts and a horde entry. `mp`: the game's multiplayer settings. */
async function arena(page: Page, mp: Record<string, unknown> = {}): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async (mp) => {
    const sfm = window.sfm;
    await sfm.newProject('Rules', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 });
    sfm.placePlayerStart(6, 10, 0);
    for (const [x, y, a] of [
      [22, 6, 180],
      [22, 15, 180],
      [13, 6, 90],
      [13, 15, 270],
    ] as const)
      sfm.placeThing(x, y, 'start_dm', { angle: a });
    sfm.placeThing(20, 10, 'horde_spawn');
    sfm.placeThing(24, 16, 'exit');
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, ...mp } });
  }, mp);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** The game's Multiplayer (deathmatch) or Horde with bots; `form`: change this match's rules on the setup screen first. */
async function withBots(page: Page, mode: 'deathmatch' | 'horde', bots: number, form?: () => Promise<void>): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(mode === 'horde' ? 'title-horde' : 'title-multiplayer').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill('Tester');
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId(`mp-mode-${mode}`).click();
  await page.getByTestId('mp-bots').fill(String(bots));
  if (mode === 'horde') await page.getByTestId('mp-skill-hard').click();
  if (form) {
    await page.getByTestId('mp-rules').locator('summary').click();
    await form();
  }
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  expect((await info(page)).mode).toBe(mode);
}

/** Wait (game time) until the bot is back, then the player kills it. */
const killBot = (page: Page, slot: number) =>
  page.evaluate((slot) => {
    const p = window.sfm.play;
    const bot = () => p.match()!.fighters.find((f) => f.slot === slot)!;
    for (let t = 0; t < 12 && bot().dead; t += 0.1) {
      p.setCondition(100, 100);
      p.simulate({}, 0.1);
    }
    p.hurtFighter(slot, 1000, 0);
    return bot().dead;
  }, slot);

test('deathmatch: play to score 3 (chosen for this match) ends at 3 kills', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await arena(page);
  await withBots(page, 'deathmatch', 1, async () => {
    // It starts from the game's own rules.
    await expect(page.getByTestId('mp-rule-score')).toHaveValue('20');
    await page.getByTestId('mp-rule-score').fill('3');
    await page.getByTestId('mp-rule-protect').fill('0');
  });
  const bot = (await info(page)).fighters.find((f) => f.kind === 'bot')!.slot;
  expect(await killBot(page, bot)).toBe(true);
  expect(await killBot(page, bot)).toBe(true);
  let s = await status(page);
  expect(s.phase).toBe('playing');
  expect(s.scores.find((l) => l.slot === 0)!.frags).toBe(2);
  expect(await killBot(page, bot)).toBe(true);
  s = await status(page);
  expect(s.phase).toBe('over');
  expect(s.result).toBe('Tester wins with 3 kills!');
  // The game's own setting is unchanged (the choice was for this match).
  expect(await page.evaluate(() => window.sfm.gameSettings().multiplayer.deathmatch.fragLimit)).toBe(20);
  expect(errors).toEqual([]);
});

test('deathmatch with No limit (Game settings): goes on past 20 kills and 10 minutes; the host ends it from the pause menu', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page, { deathmatch: { spawnProtection: 0, respawnTime: 1 } });
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Multiplayer').click();
  await expect(page.getByTestId('gs-mp-dm-score')).toHaveValue('20');
  await page.getByTestId('gs-mp-dm-score-none').check();
  await page.getByTestId('gs-mp-dm-time-none').check();
  await expect(page.getByTestId('gs-mp-dm-endless-note')).toContainText('The match goes on until the host ends it from the pause menu');
  await page.getByTestId('game-settings-done').click();
  const dm = await page.evaluate(() => window.sfm.gameSettings().multiplayer.deathmatch);
  expect([dm.fragLimit, dm.timeLimit]).toEqual([0, 0]);

  await withBots(page, 'deathmatch', 1);
  const bot = (await info(page)).fighters.find((f) => f.kind === 'bot')!.slot;
  for (let i = 0; i < 21; i++) expect(await killBot(page, bot)).toBe(true);
  // Past the usual 10 minutes as well.
  await page.evaluate(() => {
    for (let t = 0; t < 620; t += 5) {
      window.sfm.play.setCondition(100, 100);
      window.sfm.play.simulate({}, 5);
    }
  });
  let s = await status(page);
  expect(s.scores.find((l) => l.slot === 0)!.frags).toBeGreaterThanOrEqual(21);
  expect(s.phase).toBe('playing');
  expect(s.timeLeft).toBeNull();

  // Up again if a bot just got the player (the death screen covers the pause button).
  await page.evaluate(() => {
    const p = window.sfm.play;
    if (p.state()!.dead) {
      p.simulate({}, 1.5);
      p.respawn();
    }
  });
  await page.getByTestId('play-pause').click();
  await page.getByTestId('mpx-end').click();
  await expect(page.getByTestId('mpx-end-confirm')).toBeVisible();
  await page.getByTestId('mpx-end-yes').click();
  s = await status(page);
  expect(s.phase).toBe('over');
  expect(s.result).toBe('The host ended the match.');
  expect(errors).toEqual([]);
});

test('deathmatch: a 1 minute time limit ends the match', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await arena(page, { deathmatch: { fragLimit: 0, timeLimit: 1, tie: 'draw' } });
  await withBots(page, 'deathmatch', 1);
  let s = await status(page);
  expect(s.timeLeft).toBeLessThanOrEqual(60);
  await page.evaluate(() => window.sfm.play.simulate({}, 50));
  s = await status(page);
  expect(s.phase).toBe('playing');
  expect(s.timeLeft).toBeLessThanOrEqual(10);
  await page.evaluate(() => window.sfm.play.simulate({}, 11));
  s = await status(page);
  expect(s.phase).toBe('over');
  expect(s.result).toMatch(/^Time's up\./);
  expect(errors).toEqual([]);
});

test('deathmatch: spawn protection blocks damage until the player fires, and again after coming back', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await arena(page, { deathmatch: { spawnProtection: 3, respawnTime: 1 } });
  await withBots(page, 'deathmatch', 1);
  const hurtMe = () =>
    page.evaluate(() => {
      window.sfm.play.hurtFighter(0, 1000);
      return window.sfm.play.state()!;
    });
  let me = await hurtMe();
  expect(me.dead).toBe(false);
  expect(me.health).toBe(100);
  // Firing ends it.
  await page.evaluate(() => window.sfm.play.fire());
  me = await hurtMe();
  expect(me.dead).toBe(true);
  // Back again: protected again, until it runs out (3 s).
  await page.evaluate(() => {
    window.sfm.play.simulate({}, 1.5);
    window.sfm.play.respawn();
  });
  me = await hurtMe();
  expect(me.dead).toBe(false);
  await page.evaluate(() => window.sfm.play.simulate({}, 3.2));
  me = await hurtMe();
  expect(me.dead).toBe(true);
  expect(errors).toEqual([]);
});

/** Horde: beat waves with the bots' help (the player kept alive), each round `step` game seconds. */
const playHorde = (page: Page, until: 'over' | 'wave3', step = 1) =>
  page.evaluate(
    ([until, step]) => {
      const p = window.sfm.play;
      const seen: { wave: number; phase: string; health: number; reserve: number }[] = [];
      for (let i = 0; i < 400; i++) {
        const s = p.match()!.status!;
        if (until === 'over' && s.phase === 'over') break;
        if (until === 'wave3' && (s.wave >= 3 || s.phase === 'over')) break;
        // Hurt and short of ammo while fighting: the refill shows in the break.
        if (s.phase === 'playing') {
          p.setCondition(40, 100);
          p.setReserve('bullets', 0);
        }
        p.simulate({}, step);
        const after = p.match()!.status!;
        const me = p.state()!;
        if (after.phase === 'break' && !seen.some((x) => x.wave === after.wave && x.phase === 'break'))
          seen.push({ wave: after.wave, phase: after.phase, health: me.health, reserve: me.reserve.bullets });
      }
      return { status: p.match()!.status!, seen };
    },
    [until, step] as const,
  );

test('horde: 2 waves are won after wave 2, and the refill (ammo and health) comes between waves', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page, { horde: { waves: 2, firstWave: 1, growth: 0, breakTime: 3, bossEvery: 0, enemies: ['zombie'], refill: 'all' } });
  await withBots(page, 'horde', 2);
  const run = await playHorde(page, 'over');
  expect(run.status.phase).toBe('over');
  expect(run.status.result).toBe('All 2 waves beaten!');
  expect(run.status.wave).toBe(2);
  // Between waves 1 and 2: full health and ammo back.
  const brk = run.seen.find((x) => x.wave === 1)!;
  expect(brk).toBeTruthy();
  expect(brk.health).toBe(100);
  expect(brk.reserve).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("horde: Endless (chosen for this match) keeps going past the game's number of waves", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page, { horde: { waves: 2, firstWave: 1, growth: 0, breakTime: 3, bossEvery: 0, enemies: ['zombie'], refill: 'none' } });
  await withBots(page, 'horde', 2, async () => {
    await expect(page.getByTestId('mp-rule-waves')).toHaveValue('2');
    await page.getByTestId('mp-rule-waves-none').check();
  });
  const run = await playHorde(page, 'wave3');
  expect(run.status.phase).not.toBe('over');
  expect(run.status.wave).toBe(3);
  expect(run.status.waves).toBe(0);
  // No refill chosen: the player stays short of ammo in the break.
  expect(run.seen.find((x) => x.wave === 1)!.reserve).toBe(0);
  expect(errors).toEqual([]);
});
