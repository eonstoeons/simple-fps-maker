/**
 * NET builder (spec §7, tests §11.5): real online games between two browsers on this computer, connected with
 * invite and reply codes (WebRTC, no server). Nothing here is mocked: the guest joins through the host's in-game
 * menu, mid-map, and everything checked travels over the real connection.
 *
 * Not covered here (needs two real networks or a slow line; see the manual check in tests/BUGS.md MPX notes):
 * networks that block direct connections, a connection that drops mid-game, invites older than 30 minutes.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

// Two browsers on one computer: plain local addresses (not private mDNS names), so they find each other without a network.
test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

const info = (page: Page) => page.evaluate(() => window.sfm.play.match());
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

/**
 * One big room (inside x 5…25, y 5…17), multiplayer on, deathmatch starts, a red key and a checkpoint, and a zombie
 * shut in a small room of its own (it cannot reach anyone, so it only shows its health).
 */
async function arena(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Late join', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 });
    sfm.createRoom(32, 4, 6, 6, { roomHeight: 32 });
    sfm.placePlayerStart(6, 10, 0);
    sfm.setGameSettings({
      multiplayer: {
        enabled: true,
        internet: false,
        deathmatch: { fragLimit: 0, timeLimit: 0 },
        horde: { waves: 3, firstWave: 2, breakTime: 3, bossEvery: 0 },
      },
    });
    for (const [x, y, a] of [
      [22, 6, 180],
      [22, 15, 180],
      [13, 6, 90],
      [13, 15, 270],
    ] as const)
      sfm.placeThing(x, y, 'start_dm', { angle: a });
    sfm.placeThing(9, 14, 'key_red');
    sfm.placeThing(16, 10, 'checkpoint');
    sfm.placeThing(34, 7, 'enemy_zombie');
    sfm.placeThing(24, 16, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** The title screen's entries: Co-op, Horde, Multiplayer (deathmatch and team) and Join a Game. */
type Entry = 'coop' | 'horde' | 'multiplayer' | 'join';
async function openMultiplayer(page: Page, name: string, entry: Entry): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(`title-${entry}`).click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill(name);
}

/** A second browser with its own (different) game, on the Join a game screen. */
async function guestBrowser(browser: Browser, name: string) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const guest = await ctx.newPage();
  await guest.goto('/');
  await expect(guest.getByTestId('home')).toBeVisible();
  await guest.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await guest.evaluate(async () => {
    await window.sfm.newProject('Guest copy', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  await openMultiplayer(guest, name, 'join');
  return { ctx, guest };
}

/** The host, mid-game: Esc menu → Invite a player. Returns the invite code. */
async function inviteFromMenu(page: Page): Promise<string> {
  await page.getByTestId('play-pause').click();
  await expect(page.getByTestId('mpx-menu')).toBeVisible();
  await page.getByTestId('mpx-invite').click();
  const code = await page.getByTestId('mpx-invite-code').inputValue({ timeout: 20_000 });
  expect(code).toMatch(/^SFM1-I-/);
  return code;
}

/** The guest pastes the invite and makes a reply; the host pastes it in the in-game menu. */
async function joinWith(page: Page, guest: Page, code: string): Promise<void> {
  await guest.getByTestId('mp-invite-input').fill(code);
  await guest.getByTestId('mp-make-reply').click();
  const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 20_000 });
  expect(reply).toMatch(/^SFM1-R-/);
  await page.getByTestId('mpx-reply-input').fill(reply);
  await page.getByTestId('mpx-connect').click();
  await expect(guest.getByTestId('play-view'))
    .toBeVisible({ timeout: 40_000 })
    .catch(async (e) => {
      // What the host saw, to tell a failed connection from a slow download.
      console.log('host menu:', await page.getByTestId('mpx-menu').textContent().catch(() => '(closed)'));
      console.log('host players:', JSON.stringify(await page.evaluate(() => window.sfm.play.players())));
      throw e;
    });
  await expect.poll(async () => (await info(guest))?.online, { timeout: 20_000 }).toBe('guest');
}

/** Host an online game alone and start it. */
async function hostAlone(page: Page, mode: 'coop' | 'deathmatch' | 'horde'): Promise<void> {
  await openMultiplayer(page, 'Hosty', mode === 'deathmatch' ? 'multiplayer' : mode);
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId(`mp-mode-${mode}`).click();
  if (mode === 'coop') await page.getByTestId('mp-mission').click();
  await page.getByTestId('mp-start-online').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(async () => (await info(page))?.online, { timeout: 20_000 }).toBe('host');
}

test('co-op: invite from the in-game menu, the guest joins next to the host with the keys and checkpoint, gets downed, revived, and kicked', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page);
  await hostAlone(page, 'coop');
  // Alone: enemies have their own health.
  const alone = await state(page);
  const zombie = alone.enemies[0];
  expect((await info(page))!.enemyScale).toBe(1);
  // The host takes the red key and reaches the checkpoint before anyone joins.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(9.5, 14.5);
    p.simulate({}, 0.2);
    p.teleport(16.5, 10.5);
    p.simulate({}, 0.2);
    p.teleport(11.5, 8.5);
    p.face(0);
  });
  const hostNow = await state(page);
  expect(hostNow.keys).toContain('red');
  expect(hostNow.checkpoint).toBe(1);

  // Mid-game: Esc menu → Invite a player. The player list shows the host.
  const code = await inviteFromMenu(page);
  await expect(page.getByTestId('mpx-player-0')).toContainText('Hosty');
  await expect(page.getByTestId('mpx-player-0')).toContainText('host');
  const { ctx, guest } = await guestBrowser(browser, 'Guesty');
  const guestErrors = collectErrors(guest);
  await joinWith(page, guest, code);

  // The guest starts next to the host (not at the map start), with the team's red key and checkpoint.
  const g0 = await state(guest);
  const h0 = await state(page);
  expect(Math.hypot(g0.x - h0.x, g0.y - h0.y)).toBeLessThan(6);
  expect(Math.hypot(g0.x - 6.5, g0.y - 10.5)).toBeGreaterThan(2);
  expect(g0.keys).toContain('red');
  expect(g0.checkpoint).toBe(1);
  expect(g0.health).toBeGreaterThan(0);
  expect(g0.dead).toBe(false);
  // Both see two players, once each.
  await expect
    .poll(
      async () =>
        (await info(page))!.fighters
          .filter((f) => !f.left)
          .map((f) => f.name)
          .sort(),
      { timeout: 15_000 },
    )
    .toEqual(['Guesty', 'Hosty']);
  expect((await info(guest))!.fighters.map((f) => f.name).sort()).toEqual(['Guesty', 'Hosty']);

  // Two players: enemies have 20% more health (the documented default).
  await expect.poll(async () => (await info(page))!.enemyScale, { timeout: 5000 }).toBeCloseTo(1.2);
  await expect.poll(async () => (await state(page)).enemies.find((e) => e.id === zombie.id)!.health, { timeout: 5000 }).toBeCloseTo(zombie.health * 1.2, 0);

  // The player list: the guest, with a ping; the host can kick.
  await expect(page.getByTestId('mpx-players')).toContainText('Guesty', { timeout: 10_000 });
  const gslot = (await info(guest))!.fighters.find((f) => f.name === 'Guesty')!.slot;
  await expect(page.getByTestId(`mpx-ping-${gslot}`)).toBeVisible({ timeout: 10_000 });
  await page.getByTestId('play-resume').click();

  // The guest goes down: a countdown on their screen, a note on the host's.
  await guest.evaluate(() => window.sfm.play.damage(1000));
  await expect(guest.getByTestId('match-down')).toBeVisible({ timeout: 5000 });
  await expect(guest.getByTestId('match-down')).toContainText('You are down');
  await expect(page.getByTestId('match-downed')).toContainText('Guesty is down', { timeout: 10_000 });
  // The guest cannot get up alone.
  expect(
    await guest.evaluate(() => {
      try {
        return window.sfm.play.respawn();
      } catch {
        return false;
      }
    }),
  ).toBe(false);

  // The host walks over and presses Use: the guest is back with half health.
  const gDown = (await info(page))!.fighters.find((f) => f.name === 'Guesty')!;
  await page.evaluate(([x, y]) => window.sfm.play.teleport(x + 0.8, y), [gDown.x, gDown.y] as const);
  await page.evaluate(() => window.sfm.play.use(0.1));
  await expect.poll(async () => (await state(guest)).dead, { timeout: 10_000 }).toBe(false);
  expect((await state(guest)).health).toBe(50);
  await expect(page.getByTestId('match-downed')).toBeHidden({ timeout: 10_000 });
  // Using again does not revive twice (nothing to revive).
  await page.evaluate(() => window.sfm.play.use(0.1));
  expect((await state(guest)).health).toBe(50);

  // Down again, nobody comes: after 15 s the guest comes back at the checkpoint.
  await guest.evaluate(() => window.sfm.play.damage(1000));
  await expect(guest.getByTestId('match-down')).toBeVisible({ timeout: 5000 });
  const back = await guest.evaluate(() => {
    const p = window.sfm.play;
    for (let i = 0; i < 40 && p.state()!.dead; i++) {
      p.simulate({}, 0.5);
      try {
        if (p.state()!.dead) p.respawn();
      } catch {
        /* not yet */
      }
    }
    return p.state()!;
  });
  expect(back.dead).toBe(false);
  expect(Math.hypot(back.x - 16.5, back.y - 10.5)).toBeLessThan(1);
  // The host accepts the guest there (it does not pull them back), once its own 15 s have passed too (the guest's
  // clock was run fast above; the host keeps real time and does not take a guest's word for the wait).
  await expect
    .poll(
      async () => {
        const g = (await info(page))!.fighters.find((f) => f.name === 'Guesty')!;
        return !g.dead && Math.hypot(g.x - 16.5, g.y - 10.5) < 1;
      },
      { timeout: 30_000 },
    )
    .toBe(true);

  // Kick, with a confirmation first.
  await page.getByTestId('play-pause').click();
  await page.getByTestId(`mpx-kick-${gslot}`).click();
  await expect(page.getByTestId('mpx-kick-confirm')).toContainText('Kick Guesty?');
  await page.getByTestId('mpx-kick-no').click();
  await expect(page.getByTestId('mpx-kick-confirm')).toBeHidden();
  await expect(page.getByTestId('mpx-players')).toContainText('Guesty');
  await page.getByTestId(`mpx-kick-${gslot}`).click();
  await page.getByTestId('mpx-kick-yes').click();
  await expect(guest.getByTestId('mp-error')).toContainText('removed you', { timeout: 15_000 });
  await expect(page.getByTestId('mpx-players')).not.toContainText('Guesty', { timeout: 15_000 });
  await expect.poll(async () => (await info(page))!.fighters.find((f) => f.name === 'Guesty')?.left ?? true, { timeout: 15_000 }).toBe(true);
  await page.screenshot({ path: 'test-results/play-shots/mpx-coop-menu.png' });
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});

test('deathmatch with 7 bots: a late joiner takes a bot’s place at a start, a wrong reply is refused plainly, and the host leaving is said plainly', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page);
  await openMultiplayer(page, 'Hosty', 'multiplayer');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-deathmatch').click();
  await expect(page.getByTestId('mp-mode-deathmatch')).toContainText('Up to 8 players');
  for (let i = 0; i < 9; i++) {
    const add = page.getByTestId('mp-add-bot');
    if (!(await add.isEnabled().catch(() => false))) break;
    await add.click();
  }
  await expect(page.getByTestId('mp-screen')).toContainText('Players 8 / 8');
  // Full of bots, but there is room for a person: a bot makes way.
  await expect(page.getByTestId('mp-invite')).toBeEnabled();
  await page.getByTestId('mp-start-online').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(async () => (await info(page))?.fighters.length, { timeout: 20_000 }).toBe(8);

  // A reply that is not a reply: refused in plain words.
  await inviteFromMenu(page);
  await page.getByTestId('mpx-reply-input').fill('SFM1-R-nonsense');
  await page.getByTestId('mpx-connect').click();
  await expect(page.getByTestId('mpx-error')).toContainText('That reply code is not valid');
  // A fresh code each time; the old one closes.
  await page.getByTestId('mpx-invite-cancel').click();
  await page.getByTestId('mpx-invite').click();
  const code = await page.getByTestId('mpx-invite-code').inputValue({ timeout: 20_000 });

  const { ctx, guest } = await guestBrowser(browser, 'Guesty');
  const guestErrors = collectErrors(guest);
  await joinWith(page, guest, code);
  // Still 8: one bot left to make room. Nobody is there twice.
  await expect.poll(async () => (await info(page))!.fighters.filter((f) => !f.left).length, { timeout: 15_000 }).toBe(8);
  const hostView = (await info(page))!.fighters.filter((f) => !f.left);
  expect(hostView.filter((f) => f.kind === 'bot')).toHaveLength(6);
  expect(hostView.filter((f) => f.name === 'Guesty')).toHaveLength(1);
  expect((await info(guest))!.fighters.filter((f) => !f.left)).toHaveLength(8);
  // The guest starts at a start (the map's 4 markers, or open floor the game adds when 8 need more), alive, with full
  // health, in the arena and not on top of anyone.
  const g = await state(guest);
  expect(g.dead).toBe(false);
  expect(g.health).toBe(100);
  expect(g.x).toBeGreaterThan(4.5);
  expect(g.x).toBeLessThan(26);
  expect(g.y).toBeGreaterThan(4.5);
  expect(g.y).toBeLessThan(18);
  for (const o of (await info(guest))!.fighters.filter((f) => f.name !== 'Guesty' && !f.dead && !f.left))
    expect(Math.hypot(o.x - g.x, o.y - g.y)).toBeGreaterThan(0.6);
  // The scoreboard counts the guest.
  await expect.poll(async () => (await info(page))!.status!.scores.some((l) => l.name === 'Guesty'), { timeout: 10_000 }).toBe(true);

  // The host leaves the map: everyone is back in the lobby. Then the host closes the game: the guest is told plainly.
  await page.getByTestId('play-exit').click();
  await expect(guest.getByTestId('mp-roster')).toContainText('Guesty', { timeout: 15_000 });
  await page.getByTestId('mp-close').click();
  await expect(guest.getByTestId('mp-error')).toContainText('The host has left the game.', { timeout: 20_000 });
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});

test('horde, through the sfm API: invite, join, accept the reply, players, kick; the late joiner starts away from the enemies, which are tougher for two', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page);
  await page.evaluate(() => {
    window.sfm.placeThing(23, 10, 'horde_spawn');
    window.sfm.placeThing(5, 5, 'horde_spawn');
  });
  await hostAlone(page, 'horde');
  // The host's clock waits while the guest gets ready (alone, the first wave could end the game before they arrive:
  // a horde that is over takes nobody in, they wait for the next game).
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const code = await page.evaluate(() => window.sfm.play.invite());
  expect(code).toMatch(/^SFM1-I-/);
  const { ctx, guest } = await guestBrowser(browser, 'Guesty');
  const guestErrors = collectErrors(guest);
  // A reply is not an invite: refused plainly.
  expect(await guest.evaluate(() => window.sfm.play.join('SFM1-R-abc'))).toBeNull();
  expect(await guest.evaluate(() => window.sfm.lastError()?.message)).toMatch(/reply code|not a join code|damaged/);
  const reply = await guest.evaluate((c) => window.sfm.play.join(c), code!);
  expect(reply).toMatch(/^SFM1-R-/);
  expect(await page.evaluate((r) => window.sfm.play.acceptReply(r), reply!)).toBe(true);
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 40_000 });
  await expect.poll(async () => (await info(guest))?.online, { timeout: 20_000 }).toBe('guest');
  const g = await state(guest);
  expect(g.dead).toBe(false);
  // Not on top of an enemy.
  const foes = (await state(page)).enemies.filter((e) => e.mode !== 'dead');
  for (const e of foes) expect(Math.hypot(e.x - g.x, e.y - g.y)).toBeGreaterThan(1.5);
  // Tougher for two once the host counts the guest in (a moment after the guest's game shows: waited for, as below).
  await expect.poll(async () => (await info(page))!.enemyScale, { timeout: 15_000 }).toBeCloseTo(1.2);
  // sfm.play.players(): both, the host marked, the guest's ping measured.
  await expect
    .poll(async () => (await page.evaluate(() => window.sfm.play.players())).map((p) => [p.name, p.host, p.ping !== null || p.host]), { timeout: 15_000 })
    .toEqual([
      ['Hosty', true, true],
      ['Guesty', false, true],
    ]);
  const slot = (await page.evaluate(() => window.sfm.play.players())).find((p) => p.name === 'Guesty')!.slot;
  expect(await page.evaluate(() => window.sfm.play.kick(0))).toBe(false);
  expect(await guest.evaluate((s) => window.sfm.play.kick(s), slot)).toBe(false);
  expect(await page.evaluate((s) => window.sfm.play.kick(s), slot)).toBe(true);
  await expect(guest.getByTestId('mp-error')).toContainText('removed you', { timeout: 15_000 });
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});
