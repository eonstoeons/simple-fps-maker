/**
 * QA (QPL): the match rules nobody had played in a browser yet, chosen the way a player does on the setup screen (real
 * mouse and keyboard): sudden death, "Start with", power-ups off, Team with No limit for score and time, tougher each
 * wave and team lives in horde. The game's clock is held, so game time runs only when the test says.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const info = (page: Page) => page.evaluate(() => window.sfm.play.match()!);
const status = async (page: Page) => (await info(page)).status!;
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

/** A big room with deathmatch and team starts, a horde entry and a speed power-up. `mp`: the game's multiplayer settings. */
async function arena(page: Page, mp: Record<string, unknown> = {}): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async (mp) => {
    const sfm = window.sfm;
    await sfm.newProject('QA Rules', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 });
    sfm.placePlayerStart(6, 10, 0);
    for (const [x, y, a] of [
      [22, 6, 180],
      [22, 15, 180],
      [13, 6, 90],
      [13, 15, 270],
    ] as const)
      sfm.placeThing(x, y, 'start_dm', { angle: a });
    sfm.placeThing(7, 6, 'start_red', { angle: 0 });
    sfm.placeThing(7, 15, 'start_red', { angle: 0 });
    sfm.placeThing(24, 6, 'start_blue', { angle: 180 });
    sfm.placeThing(24, 15, 'start_blue', { angle: 180 });
    sfm.placeThing(20, 10, 'horde_spawn');
    sfm.placeThing(16, 12, 'power_speed');
    sfm.placeThing(24, 16, 'exit');
    const id = sfm.getProject()!.levels[0].id;
    sfm.setMapTypes(id, { deathmatch: true, team: true, horde: true });
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, ...mp } });
  }, mp);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Title screen → Multiplayer or Horde → Play with bots, with the mouse; `rules`: change this match's rules first. */
async function setup(page: Page, mode: 'deathmatch' | 'team' | 'horde', bots: number, rules?: () => Promise<void>): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(mode === 'horde' ? 'title-horde' : 'title-multiplayer').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill('Tester');
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId(`mp-mode-${mode}`).click();
  await page.getByTestId('mp-bots').fill(String(bots));
  if (rules) {
    await page.getByTestId('mp-rules').locator('summary').click();
    await rules();
  }
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  expect((await info(page)).mode).toBe(mode);
}

/** Type a new number into a box the way a person does: click it, delete what is there with Backspace, type. */
async function typeNumber(page: Page, testId: string, text: string): Promise<void> {
  const box = page.getByTestId(testId);
  await box.click();
  await page.keyboard.press('End');
  const old = await box.inputValue();
  for (let i = 0; i < old.length; i++) await page.keyboard.press('Backspace');
  await page.keyboard.type(text);
  await expect(box).toHaveValue(text);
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

const powerUps = async (page: Page) => (await state(page)).pickups.filter((p) => p.type.startsWith('power_')).length;

test('deathmatch rules typed on the setup screen: a pistol only, no power-ups, 1 minute; a tie goes to sudden death, shown on the HUD', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await arena(page);
  await setup(page, 'deathmatch', 1, async () => {
    // Typed with the keyboard: Backspace over the old number, then the new one.
    await page.getByTestId('mp-rule-score-none').click();
    await expect(page.getByTestId('mp-rule-score')).toHaveCount(0);
    await typeNumber(page, 'mp-rule-time', '1');
    await typeNumber(page, 'mp-rule-protect', '0');
    await page.getByTestId('mp-rule-tie').selectOption('sudden');
    await page.getByTestId('mp-rule-start-with').selectOption('pistol');
    await page.getByTestId('mp-rule-powerups').click();
    await expect(page.getByTestId('mp-rule-powerups')).not.toBeChecked();
  });
  // A pistol only, for the player and the bot; the power-up is not in the map.
  const me = await state(page);
  expect(me.owned).toEqual(['pistol']);
  expect(me.weapon).toBe('pistol');
  const bot = (await info(page)).fighters.find((f) => f.kind === 'bot')!;
  expect(bot.owned).toEqual(['pistol']);
  expect(await powerUps(page)).toBe(0);
  let s = await status(page);
  expect(s.timeLeft).toBeLessThanOrEqual(60);
  await expect(page.getByTestId('match-clock')).toBeVisible();

  // Both die by themselves once (−1 each, still level), and come back with a pistol only.
  await page.evaluate((slot) => {
    const p = window.sfm.play;
    p.damage(1000);
    p.hurtFighter(slot, 1000);
    p.simulate({}, 2);
    p.respawn();
    for (let t = 0; t < 4; t += 0.25) {
      p.setCondition(100, 100);
      p.simulate({}, 0.25);
    }
  }, bot.slot);
  expect((await state(page)).owned).toEqual(['pistol']);
  const back = (await info(page)).fighters.find((f) => f.slot === bot.slot)!;
  expect(back.dead).toBe(false);
  expect(back.owned).toEqual(['pistol']);

  // Nobody scores in the rest of the minute (the player is kept alive): time's up on a tie, so sudden death.
  await page.evaluate(() => {
    for (let t = 0; t < 56; t += 0.25) {
      window.sfm.play.setCondition(100, 100);
      window.sfm.play.simulate({}, 0.25);
    }
  });
  s = await status(page);
  expect(s.scores.map((l) => l.frags)).toEqual([-1, -1]);
  expect(s.phase).toBe('playing');
  expect(s.sudden).toBe(true);
  expect(s.timeLeft).toBeNull();
  await expect(page.getByTestId('kill-feed')).toContainText('sudden death');
  // The HUD says so while it lasts (not only the passing message).
  await expect(page.getByTestId('match-clock')).toContainText('Sudden death');
  expect(errors).toEqual([]);
});

test('deathmatch sudden death: the next kill wins ("1 kill", not "1 kills")', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await arena(page, { deathmatch: { fragLimit: 0, timeLimit: 1, tie: 'sudden', spawnProtection: 0, startWith: 'pistol' } });
  await setup(page, 'deathmatch', 1);
  await page.evaluate(() => {
    for (let t = 0; t < 61; t += 0.25) {
      window.sfm.play.setCondition(100, 100);
      window.sfm.play.simulate({}, 0.25);
    }
  });
  expect((await status(page)).sudden).toBe(true);
  const bot = (await info(page)).fighters.find((f) => f.kind === 'bot')!.slot;
  expect(await killBot(page, bot)).toBe(true);
  const s = await status(page);
  expect(s.phase).toBe('over');
  expect(s.result).toBe("Time's up. Tester wins with 1 kill!");
  await expect(page.getByTestId('match-frags')).toContainText('1 kill ·');
  expect(errors).toEqual([]);
});

test('team with No limit for score and time (this match): every weapon, power-ups on; goes past 30 kills and 10 minutes until the host ends it', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await arena(page, { team: { spawnProtection: 0, respawnTime: 1 } });
  await setup(page, 'team', 1, async () => {
    await expect(page.getByTestId('mp-rule-score')).toHaveValue('30');
    await page.getByTestId('mp-rule-score-none').click();
    await page.getByTestId('mp-rule-time-none').click();
    await expect(page.getByTestId('mp-rule-endless-note')).toContainText('until the host ends it');
    await page.getByTestId('mp-rule-start-with').selectOption('all');
    await expect(page.getByTestId('mp-rule-powerups')).toBeChecked();
  });
  const me = await state(page);
  expect(me.owned.length).toBeGreaterThan(5);
  expect(me.reserve.bullets).toBeGreaterThan(0);
  const bot = (await info(page)).fighters.find((f) => f.kind === 'bot')!;
  expect(bot.owned.length).toBeGreaterThan(5);
  expect(await powerUps(page)).toBe(1);
  // Red (the player) against blue (the bot).
  const teams = (await status(page)).scores.map((l) => l.team).sort();
  expect(teams).toEqual([0, 1]);
  await expect(page.getByTestId('match-clock')).toHaveCount(0);

  for (let i = 0; i < 31; i++) expect(await killBot(page, bot.slot)).toBe(true);
  await page.evaluate(() => {
    for (let t = 0; t < 620; t += 5) {
      window.sfm.play.setCondition(100, 100);
      window.sfm.play.simulate({}, 5);
    }
  });
  let s = await status(page);
  expect(s.teamScores[0]).toBeGreaterThanOrEqual(31);
  expect(s.phase).toBe('playing');
  expect(s.timeLeft).toBeNull();
  await page.evaluate(() => {
    const p = window.sfm.play;
    if (p.state()!.dead) {
      p.simulate({}, 1.5);
      p.respawn();
    }
  });
  await page.getByTestId('play-pause').click();
  // MPX-4: an offline game with bots has no invite; the menu says how to play with friends instead.
  await expect(page.getByTestId('mpx-invite')).toHaveCount(0);
  await expect(page.getByTestId('mpx-offline-note')).toContainText('Host an online game');
  await page.getByTestId('mpx-end').click();
  await page.getByTestId('mpx-end-yes').click();
  s = await status(page);
  expect(s.phase).toBe('over');
  expect(s.result).toBe('The host ended the match.');
  expect(errors).toEqual([]);
});

test('horde: enemies 50% tougher each wave, and 1 team life (shown on the HUD): the second one out ends it', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page, {
    horde: { waves: 3, firstWave: 2, growth: 0, breakTime: 3, bossEvery: 0, enemies: ['zombie'], refill: 'none', toughen: 50, lives: 1, revive: false },
  });
  await setup(page, 'horde', 2, async () => {
    // The game's own rules are what the setup starts from.
    await expect(page.getByTestId('mp-rule-waves')).toHaveValue('3');
    await expect(page.getByTestId('mp-rule-toughen')).toHaveValue('50');
    await expect(page.getByTestId('mp-rule-lives')).toHaveValue('1');
    await page.getByTestId('mp-skill-hard').click();
  });
  await expect(page.getByTestId('match-lives')).toContainText('1');
  /** Game time until a wave's first enemy is in: its full health. */
  const freshHealth = (wave: number) =>
    page.evaluate((wave) => {
      const p = window.sfm.play;
      for (let i = 0; i < 2000; i++) {
        const s = p.match()!.status!;
        const zs = p.state()!.enemies.filter((e) => e.health > 0);
        if (s.wave === wave && s.phase === 'playing' && zs.length) return Math.max(...zs.map((e) => e.health));
        p.setCondition(100, 100);
        p.simulate({}, 0.1);
      }
      return -1;
    }, wave);
  const h1 = await freshHealth(1);
  expect(h1).toBeGreaterThan(0);
  const h2 = await freshHealth(2);
  expect(h2).toBe(Math.round(h1 * 1.5));

  // The player is out (no revive): the one team life is used.
  await page.evaluate(() => window.sfm.play.damage(1000));
  await page.evaluate(() => window.sfm.play.simulate({}, 0.2));
  let s = await status(page);
  expect(s.phase).toBe('playing');
  expect(s.livesLeft).toBe(0);
  await expect(page.getByTestId('kill-feed')).toContainText('no team lives left');
  await expect(page.getByTestId('match-lives')).toContainText('0');
  // A bot out too: no lives left, the horde wins.
  const bot = (await info(page)).fighters.find((f) => f.kind === 'bot' && !f.dead)!;
  await page.evaluate((slot) => {
    window.sfm.play.hurtFighter(slot, 1000);
    window.sfm.play.simulate({}, 0.2);
  }, bot.slot);
  s = await status(page);
  expect(s.phase).toBe('over');
  expect(s.result).toBe('Out of lives on wave 2.');
  expect(errors).toEqual([]);
});

test('horde with a bot, revive on: the bot revives the downed player; the player revives the downed bot with the real E key', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await arena(page, { horde: { waves: 3, firstWave: 1, growth: 0, breakTime: 60, bossEvery: 0, enemies: ['zombie'], revive: true, lives: 0 } });
  await setup(page, 'horde', 1);
  const bot = (await info(page)).fighters.find((f) => f.kind === 'bot')!;
  // Still in the first rest (no enemies): the player goes down, the bot comes over and revives them.
  await page.evaluate(() => {
    window.sfm.play.teleport(10.5, 10.5);
    window.sfm.play.damage(1000);
  });
  await expect(page.getByTestId('match-down')).toBeVisible();
  const up = await page.evaluate(() => {
    const p = window.sfm.play;
    for (let t = 0; t < 14 && p.state()!.dead; t += 0.2) p.simulate({}, 0.2);
    return p.state()!;
  });
  expect(up.dead).toBe(false);
  expect(up.health).toBe(50);
  // The bot goes down; the player walks up to it and presses E (game time running).
  await page.evaluate((slot) => {
    window.sfm.play.hurtFighter(slot, 1000);
    window.sfm.play.simulate({}, 0.1);
  }, bot.slot);
  await expect(page.getByTestId('match-downed')).toContainText(`${bot.name} is down`);
  const lying = (await info(page)).fighters.find((f) => f.slot === bot.slot)!;
  await page.evaluate(([x, y]) => window.sfm.play.teleport(x + 0.9, y), [lying.x, lying.y] as const);
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await page.getByTestId('play-canvas').click();
  await page.keyboard.press('e');
  await expect.poll(async () => (await info(page)).fighters.find((f) => f.slot === bot.slot)!.dead, { timeout: 5_000 }).toBe(false);
  await expect(page.getByTestId('match-downed')).toBeHidden();
  expect(errors).toEqual([]);
});
