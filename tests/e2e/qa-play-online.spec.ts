/**
 * QA (QPL): match rules in real online games between two browsers on this computer (invite and reply codes, no
 * server). The host picks the rules for this match on the setup screen with the mouse; the guest's game must play by
 * them: team auto-balance (and a late joiner goes to the smaller team), "Start with" and power-ups off reaching the
 * guest, and the horde refill between waves reaching the guest.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

const info = (page: Page) => page.evaluate(() => window.sfm.play.match());
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

/** One big room with deathmatch and team starts, a horde entry and a speed power-up; multiplayer on. */
async function arena(page: Page, mp: Record<string, unknown> = {}): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async (mp) => {
    const sfm = window.sfm;
    await sfm.newProject('QA Online', 'empty');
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
    sfm.setMapTypes(sfm.getProject()!.levels[0].id, { deathmatch: true, team: true, horde: true });
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, ...mp } });
  }, mp);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** A second browser with its own game, on the Join a game screen. */
async function guestBrowser(browser: Browser, name: string) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const guest = await ctx.newPage();
  const errors = collectErrors(guest);
  await guest.goto('/');
  await expect(guest.getByTestId('home')).toBeVisible();
  await guest.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await guest.evaluate(async () => {
    await window.sfm.newProject('Guest copy', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  expect(await guest.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await guest.getByTestId('title-join').click();
  await expect(guest.getByTestId('mp-screen')).toBeVisible();
  await guest.getByTestId('mp-name').fill(name);
  return { ctx, guest, errors };
}

/** The host, mid-game: Esc menu → Invite a player; the guest pastes it, the host pastes the reply. */
async function inviteMidGame(page: Page, guest: Page): Promise<void> {
  await page.getByTestId('play-pause').click();
  await expect(page.getByTestId('mpx-menu')).toBeVisible();
  await page.getByTestId('mpx-invite').click();
  const code = await page.getByTestId('mpx-invite-code').inputValue({ timeout: 20_000 });
  expect(code).toMatch(/^SFM1-I-/);
  await guest.getByTestId('mp-invite-input').fill(code);
  await guest.getByTestId('mp-make-reply').click();
  const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 20_000 });
  expect(reply).toMatch(/^SFM1-R-/);
  await page.getByTestId('mpx-reply-input').fill(reply);
  await page.getByTestId('mpx-connect').click();
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 40_000 });
  await expect.poll(async () => (await info(guest))?.online, { timeout: 20_000 }).toBe('guest');
  await expect.poll(() => guest.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
}

/** Title screen → Multiplayer/Horde → Host an online game, this mode. */
async function hostLobby(page: Page, mode: 'team' | 'horde'): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(mode === 'horde' ? 'title-horde' : 'title-multiplayer').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill('Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId(`mp-mode-${mode}`).click();
}

test('online team: auto-balance evens out teams the host stacked; a late joiner goes to the smaller team and gets this match’s "every weapon", no power-ups', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page, { team: { spawnProtection: 0 } });
  await hostLobby(page, 'team');
  await page.getByTestId('mp-add-bot').click();
  await page.getByTestId('mp-add-bot').click();
  await expect(page.getByTestId('mp-roster').locator('li')).toHaveCount(3);
  // The host puts everyone on red with the team buttons.
  const teams = () => page.evaluate(() => window.sfm.play.players().map((p) => p.team));
  for (const slot of [1, 2]) {
    const players = await page.evaluate(() => window.sfm.play.players());
    const p = players.find((x) => x.slot === slot)!;
    if (p.team !== 'Red') await page.getByTestId(`mp-team-${slot}`).click();
  }
  await expect.poll(teams).toEqual(['Red', 'Red', 'Red']);
  // This match's rules: auto-balance (on in new games), every weapon, no power-ups.
  await page.getByTestId('mp-rules').locator('summary').click();
  await expect(page.getByTestId('mp-rule-balance')).toBeChecked();
  await page.getByTestId('mp-rule-start-with').selectOption('all');
  await page.getByTestId('mp-rule-powerups').click();
  await page.getByTestId('mp-start-online').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(async () => (await info(page))?.online, { timeout: 20_000 }).toBe('host');
  const sides = async (p: Page) => (await info(p))!.status!.scores.filter((l) => !l.left).map((l) => l.team);
  const count = (t: number[], team: number) => t.filter((x) => x === team).length;
  let t = await sides(page);
  expect(t.length).toBe(3);
  expect(Math.abs(count(t, 0) - count(t, 1))).toBe(1);
  expect((await state(page)).owned.length).toBeGreaterThan(5);
  expect((await state(page)).pickups.filter((p) => p.type.startsWith('power_'))).toEqual([]);

  // A friend joins mid-game: the smaller team, the same rules.
  const smaller = count(t, 0) < count(t, 1) ? 0 : 1;
  const { ctx, guest, errors: guestErrors } = await guestBrowser(browser, 'Guesty');
  await inviteMidGame(page, guest);
  await expect.poll(async () => (await info(page))!.fighters.find((f) => f.name === 'Guesty')?.left, { timeout: 20_000 }).toBe(false);
  t = await sides(page);
  expect(count(t, 0)).toBe(2);
  expect(count(t, 1)).toBe(2);
  const me = (await info(guest))!;
  expect(me.status!.scores.find((l) => l.slot === me.me)!.team).toBe(smaller);
  const g = await state(guest);
  expect(g.owned.length).toBeGreaterThan(5);
  expect(g.pickups.filter((p) => p.type.startsWith('power_'))).toEqual([]);
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});

test('online horde: the host chooses "Ammo and health" refill for this match; between waves the guest gets ammo and health back', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page, { horde: { waves: 3, firstWave: 1, growth: 0, breakTime: 8, bossEvery: 0, enemies: ['zombie'], refill: 'none' } });
  await hostLobby(page, 'horde');
  await page.getByTestId('mp-rules').locator('summary').click();
  await expect(page.getByTestId('mp-rule-refill')).toHaveValue('none');
  await page.getByTestId('mp-rule-refill').selectOption('all');
  await page.getByTestId('mp-start-online').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(async () => (await info(page))?.online, { timeout: 20_000 }).toBe('host');
  // The game's own setting is unchanged (the choice was for this match).
  expect(await page.evaluate(() => window.sfm.gameSettings().multiplayer.horde.refill)).toBe('none');

  const { ctx, guest, errors: guestErrors } = await guestBrowser(browser, 'Guesty');
  await inviteMidGame(page, guest);
  await expect.poll(async () => (await info(page))!.fighters.find((f) => f.name === 'Guesty')?.left, { timeout: 20_000 }).toBe(false);
  // The guest is hurt and out of bullets during wave 1.
  await expect.poll(async () => (await info(page))!.status!.phase, { timeout: 30_000 }).toBe('playing');
  await guest.evaluate(() => {
    window.sfm.play.setCondition(40, 0);
    window.sfm.play.setReserve('bullets', 0);
  });
  expect((await state(guest)).health).toBe(40);
  // The host's game beats the wave (the host shoots the zombie where it is).
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    for (let i = 0; i < 600; i++) {
      const s = p.match()!.status!;
      if (s.phase === 'break') break;
      p.setCondition(100, 100);
      const z = p.state()!.enemies.find((e) => e.health > 0);
      if (z) {
        p.teleport(z.x - 1.5, z.y);
        p.face(0);
        p.fire(0.2);
      } else p.simulate({}, 0.2);
    }
    p.holdTime(false);
  });
  const s = (await info(page))!.status!;
  expect(s.phase).toBe('break');
  expect(s.wave).toBe(1);
  // The refill reached the guest.
  await expect.poll(async () => (await state(guest)).health, { timeout: 10_000 }).toBe(100);
  expect((await state(guest)).reserve.bullets).toBeGreaterThan(0);
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});
