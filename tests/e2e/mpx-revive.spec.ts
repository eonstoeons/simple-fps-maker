/**
 * NET builder (the owner's request): down, not out in horde, with bots. A player or bot whose health runs out is down
 * for 15 s; a team mate (a person or a bot) revives them by standing next to them (people press Use). Not revived in
 * time: out until the wave is beaten. Everyone down at once: the horde wins. The last test is a real online game
 * between two browsers (invite and reply codes, no server) where the guest revives the host.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

const info = (page: Page) => page.evaluate(() => window.sfm.play.match()!);
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

/**
 * A big room (inside x 5…25, y 5…17) to play in, and two rooms shut off from it: the horde comes in in one (it can
 * never reach anyone, so the wave never ends and nothing shoots), the other is a place nobody can walk to.
 */
async function arena(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Revive', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 });
    sfm.createRoom(32, 4, 6, 6, { roomHeight: 32 });
    sfm.createRoom(32, 14, 6, 6, { roomHeight: 32 });
    sfm.placePlayerStart(6, 10, 0);
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, horde: { waves: 3, firstWave: 2, breakTime: 3, bossEvery: 0 } } });
    sfm.placeThing(34, 7, 'horde_spawn');
    sfm.placeThing(24, 16, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Horde on this computer with bots (the game's clock held: it runs only when the test says). */
async function hordeWithBots(page: Page, bots: number): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-horde').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill('Tester');
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId('mp-bots').fill(String(bots));
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  expect((await info(page)).mode).toBe('horde');
}

/** Run the game until `done` (game time, at once), at most `seconds`. */
const runUntil = (page: Page, what: 'meUp' | 'botUp', seconds: number, slot = -1) =>
  page.evaluate(
    ([what, seconds, slot]) => {
      const p = window.sfm.play;
      for (let t = 0; t < seconds; t += 0.2) {
        if (what === 'meUp' && !p.state()!.dead) break;
        if (what === 'botUp' && !p.match()!.fighters.find((f) => f.slot === slot)!.dead) break;
        p.simulate({}, 0.2);
      }
      return { me: p.state()!, match: p.match()! };
    },
    [what, seconds, slot] as const,
  );

test('horde with a bot: the player goes down and the bot revives them; the bot goes down and the player revives it', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await arena(page);
  await hordeWithBots(page, 1);
  const bot = (await info(page)).fighters.find((f) => f.kind === 'bot')!;

  // The player goes down: a 15 s countdown, and the bot comes over and revives them (half health).
  await page.evaluate(() => {
    window.sfm.play.teleport(12.5, 12.5);
    window.sfm.play.damage(1000);
  });
  expect((await state(page)).dead).toBe(true);
  await expect(page.getByTestId('match-down')).toBeVisible();
  await expect(page.getByTestId('match-down-left')).toContainText('out until the wave is beaten');
  const r = await runUntil(page, 'meUp', 14);
  expect(r.me.dead).toBe(false);
  expect(r.me.health).toBe(50);
  const b = r.match.fighters.find((f) => f.slot === bot.slot)!;
  expect(Math.hypot(b.x - r.me.x, b.y - r.me.y)).toBeLessThan(2);
  await expect(page.getByTestId('match-down')).toBeHidden();

  // The bot goes down: the same marker for everyone; the player walks over and presses Use.
  expect(await page.evaluate((s) => window.sfm.play.hurtFighter(s, 1000), bot.slot)).toBe(true);
  await page.evaluate(() => window.sfm.play.simulate({}, 0.1));
  await expect(page.getByTestId('match-downed')).toContainText(`${bot.name} is down`);
  const lying = (await info(page)).fighters.find((f) => f.slot === bot.slot)!;
  expect(lying.dead).toBe(true);
  await page.evaluate(([x, y]) => window.sfm.play.teleport(x + 0.9, y), [lying.x, lying.y] as const);
  await page.evaluate(() => window.sfm.play.use(0.1));
  const up = (await info(page)).fighters.find((f) => f.slot === bot.slot)!;
  expect(up.dead).toBe(false);
  expect(up.health).toBe(50);
  await expect(page.getByTestId('match-downed')).toBeHidden();
  expect(errors).toEqual([]);
});

test('horde with a bot: nobody can reach the player in 15 s, so they are out until the wave is beaten; then everyone down ends it', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await arena(page);
  await hordeWithBots(page, 1);
  const bot = (await info(page)).fighters.find((f) => f.kind === 'bot')!;
  // Down in the room nobody can walk to.
  await page.evaluate(() => {
    window.sfm.play.teleport(35.5, 17.5);
    window.sfm.play.damage(1000);
  });
  await expect(page.getByTestId('match-down')).toBeVisible();
  const r = await runUntil(page, 'meUp', 17);
  expect(r.me.dead).toBe(true);
  expect(r.match.status!.scores.find((l) => l.slot === 0)!.down).toBeUndefined();
  // The countdown is over: the ordinary horde note (out until the wave is beaten), no revive any more.
  await expect(page.getByTestId('match-down')).toBeHidden();
  await expect(page.getByTestId('match-dead')).toBeVisible();
  expect(r.match.status!.phase).not.toBe('over');
  // The bot goes down too: everyone is down, the horde wins.
  expect(await page.evaluate((s) => window.sfm.play.hurtFighter(s, 1000), bot.slot)).toBe(true);
  await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  const end = (await info(page)).status!;
  expect(end.phase).toBe('over');
  expect(end.result).toMatch(/Overrun/);
  expect(errors).toEqual([]);
});

test('online horde: the guest sees the host is down and revives them', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-horde').click();
  await page.getByTestId('mp-name').fill('Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-start-online').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(async () => (await info(page))?.online, { timeout: 20_000 }).toBe('host');
  const code = await page.evaluate(() => window.sfm.play.invite());
  expect(code).toMatch(/^SFM1-I-/);

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const guest = await ctx.newPage();
  const guestErrors = collectErrors(guest);
  await guest.goto('/');
  await expect(guest.getByTestId('home')).toBeVisible();
  await guest.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await guest.evaluate(async () => {
    await window.sfm.newProject('Guest copy', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  expect(await guest.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await guest.getByTestId('title-join').click();
  await guest.getByTestId('mp-name').fill('Guesty');
  const reply = await guest.evaluate((c) => window.sfm.play.join(c), code!);
  expect(reply).toMatch(/^SFM1-R-/);
  expect(await page.evaluate((r) => window.sfm.play.acceptReply(r), reply!)).toBe(true);
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 40_000 });
  await expect.poll(async () => (await info(guest))?.online, { timeout: 20_000 }).toBe('guest');

  // The host's game has the guest in it (once the guest's game is running).
  await expect.poll(async () => (await info(page)).fighters.find((f) => f.name === 'Guesty')?.left, { timeout: 20_000 }).toBe(false);
  // The host goes down: the guest sees it.
  await page.evaluate(() => {
    window.sfm.play.teleport(12.5, 12.5);
    window.sfm.play.damage(1000);
  });
  await expect(page.getByTestId('match-down')).toBeVisible();
  await expect(guest.getByTestId('match-downed')).toContainText('Hosty is down', { timeout: 10_000 });
  // The guest walks over and presses Use: the host is up with half health, on both screens.
  const h = (await info(guest)).fighters.find((f) => f.name === 'Hosty')!;
  await guest.evaluate(([x, y]) => window.sfm.play.teleport(x + 0.9, y), [h.x, h.y] as const);
  await expect.poll(async () => (await info(page)).fighters.find((f) => f.name === 'Guesty')!.x, { timeout: 10_000 }).toBeCloseTo(h.x + 0.9, 0);
  await guest.evaluate(() => window.sfm.play.use(0.1));
  await expect.poll(async () => (await state(page)).dead, { timeout: 10_000 }).toBe(false);
  expect((await state(page)).health).toBe(50);
  await expect(guest.getByTestId('match-downed')).toBeHidden({ timeout: 10_000 });
  await expect.poll(async () => (await info(guest)).fighters.find((f) => f.name === 'Hosty')!.dead, { timeout: 10_000 }).toBe(false);
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});
