/**
 * 0.8: Advanced mode (multiplayer). Bots in deathmatch and horde on one
 * computer, and a real online game between two browsers that connect with
 * invite and reply codes (WebRTC, no server), where the guest has another
 * version of the game and gets the host's copy.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

// Two browsers on one computer: use plain local addresses (not private mDNS names) so they find each other without a network.
test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

type Info = NonNullable<Awaited<ReturnType<typeof info>>>;
const info = (page: Page) => page.evaluate(() => window.sfm.play.match());

/** An empty project with one big room (inside x 5…24, y 5…16), multiplayer on, starts and weapons placed. */
async function arena(page: Page, name: string, extra: { horde?: boolean } = {}): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(
    async ({ name, horde }) => {
      const sfm = window.sfm;
      await sfm.newProject(name, 'empty');
      sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 });
      sfm.placePlayerStart(6, 10, 0);
      sfm.setGameSettings({
        multiplayer: {
          enabled: true,
          internet: false,
          deathmatch: { fragLimit: 0, timeLimit: 0 },
          horde: { waves: 3, firstWave: 3, breakTime: 3, bossEvery: 0 },
        },
      });
      for (const [x, y, a] of [
        [22, 6, 180],
        [22, 15, 180],
        [13, 6, 90],
        [13, 15, 270],
      ] as const)
        sfm.placeThing(x, y, 'start_dm', { angle: a });
      sfm.placeThing(10, 7, 'weapon_shotgun');
      sfm.placeThing(16, 13, 'weapon_rifle');
      sfm.placeThing(18, 8, 'pickup_health');
      if (horde) {
        sfm.placeThing(23, 10, 'horde_spawn');
        sfm.placeThing(5, 5, 'horde_spawn');
      }
    },
    { name, horde: !!extra.horde },
  );
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** The title screen's Multiplayer (Deathmatch/Team), Horde or Co-op entry (spec 1 §6.1). */
async function openMultiplayer(page: Page, name: string, menu: 'multiplayer' | 'horde' | 'coop' = 'multiplayer'): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(`title-${menu}`).click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill(name);
}

// Spec 1 §3 replaced "Advanced mode": new projects have MULTIPLAYER on, and the Multiplayer tab is always in the
// sidebar (Basics too). With multiplayer off it explains it and offers "Turn on multiplayer"; turning it off deletes nothing.
test('MULTIPLAYER: on for new projects, the tab is always there, off hides the tools without deleting anything', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Tools', 'starter-room');
  });
  await page.getByTestId('tab-multiplayer').click();
  await expect(page.getByTestId('thing-start_dm')).toBeVisible();
  await expect(page.getByTestId('thing-horde_spawn')).toBeVisible();
  await expect(page.getByTestId('prop-map-types')).toBeVisible();
  await expect(page.getByTestId('prop-map-type-horde')).toBeVisible();
  // Off (the switch at the top of Game settings): the tab stays, with the explanation and the button.
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('gs-mp-advanced').uncheck({ force: true });
  await expect(page.getByTestId('gs-mp-switch')).toContainText('Adds Co-op, Horde and Deathmatch');
  await page.getByTestId('game-settings-done').click();
  await expect(page.getByTestId('tab-multiplayer')).toBeVisible();
  await expect(page.getByTestId('mp-off-panel')).toBeVisible();
  await expect(page.getByTestId('prop-map-type-horde')).toHaveCount(0);
  await expect(page.getByTestId('prop-map-type-campaign')).toBeVisible();
  // "Just the basics" keeps the tab too, and Game settings → Multiplayer is not hidden behind "Show every tab".
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-basics').getByText('Just the basics').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tab-multiplayer')).toBeVisible();
  await page.getByTestId('open-game-settings').click();
  await expect(page.getByTestId('game-settings-tabs').getByText('Multiplayer')).toBeVisible();
  await page.getByTestId('game-settings-done').click();
  await page.getByTestId('mp-turn-on').click();
  await expect(page.getByTestId('thing-start_dm')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.gameSettings().multiplayer.enabled)).toBe(true);
  await page.getByTestId('prop-map-type-deathmatch').check({ force: true });
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await expect(page.getByTestId('title-multiplayer')).toBeVisible();
  expect(errors).toEqual([]);
});

test('deathmatch with bots: they arm themselves, fight and score; the scores show', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await arena(page, 'Bots DM');
  await openMultiplayer(page, 'Tester');
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId('mp-mode-deathmatch').click();
  await page.getByTestId('mp-bots').fill('3');
  await page.getByTestId('mp-skill-hard').click();
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(async () => (await info(page))?.fighters.length).toBe(4);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const start: Info = (await info(page))!;
  expect(start.mode).toBe('deathmatch');
  expect(start.fighters.filter((f) => f.kind === 'bot')).toHaveLength(3);
  // Everyone starts in a different place.
  const spots = new Set(start.fighters.map((f) => `${Math.round(f.x)},${Math.round(f.y)}`));
  expect(spots.size).toBe(4);
  let now: Info = start;
  let moved = false;
  for (let i = 0; i < 12; i++) {
    await page.evaluate(() => window.sfm.play.simulate({}, 5));
    now = (await info(page))!;
    if (!moved)
      moved = now.fighters.some((f) => {
        const b = start.fighters.find((x) => x.slot === f.slot)!;
        return f.kind === 'bot' && Math.hypot(f.x - b.x, f.y - b.y) > 2;
      });
    // Come back when killed (a player standing still is an easy target).
    await page.evaluate(() => window.sfm.play.simulate({ fire: true }, 0.05));
    const deaths = now.status!.scores.reduce((n, l) => n + l.deaths, 0);
    if (moved && deaths >= 2) break;
  }
  expect(moved).toBe(true);
  const st = now.status!;
  expect(st.scores.reduce((n, l) => n + l.deaths, 0)).toBeGreaterThanOrEqual(2);
  expect(st.scores.some((l) => l.bot && l.frags > 0)).toBe(true);
  await expect(page.getByTestId('match-strip')).toContainText('Deathmatch');
  await expect(page.getByTestId('kill-feed')).toBeVisible();
  // Hold Tab for the scores.
  await page.keyboard.down('Tab');
  await expect(page.getByTestId('scoreboard')).toBeVisible();
  await expect(page.getByTestId('score-0')).toContainText('Tester');
  await page.keyboard.up('Tab');
  await expect(page.getByTestId('scoreboard')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/play-shots/mp-bots-deathmatch.png' });
  expect(errors).toEqual([]);
});

test('horde with a bot: waves come in at the entry markers, and beating a wave brings the next', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await arena(page, 'Bots Horde', { horde: true });
  await openMultiplayer(page, 'Tester', 'horde');
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId('mp-mode-horde').click();
  await page.getByTestId('mp-bots').fill('2');
  await page.getByTestId('mp-skill-hard').click();
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(async () => (await info(page))?.fighters.length).toBe(3);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    // A strong player, so the wave does not end the game at once.
    window.sfm.play.give('rifle');
  });
  // It starts with a short rest.
  expect((await info(page))!.status!.phase).toBe('break');
  await page.evaluate(() => window.sfm.play.simulate({}, 6));
  let now: Info = (await info(page))!;
  expect(now.status!.wave).toBe(1);
  expect(now.status!.phase).toBe('playing');
  expect(now.enemies).toBeGreaterThan(0);
  await expect(page.getByTestId('match-wave')).toContainText('Wave 1');
  // The bots (and the player, firing straight ahead now and then) beat the wave.
  for (let i = 0; i < 40 && now.status!.wave < 2 && now.status!.phase !== 'over'; i++) {
    await page.evaluate(() => {
      window.sfm.play.setCondition(100, 100);
      window.sfm.play.simulate({}, 3);
    });
    now = (await info(page))!;
  }
  expect(now.status!.scores.reduce((n, l) => n + l.kills, 0)).toBeGreaterThan(0);
  expect(now.status!.wave >= 2 || now.status!.phase === 'break').toBe(true);
  expect(errors).toEqual([]);
});

/** A second browser (its own profile) with its own, different copy of a game. */
async function secondBrowser(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  return { ctx, page };
}

test('online: two browsers connect with codes, the guest gets the host’s version, and they see and hit each other', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  // The host's game.
  await arena(page, 'Host copy');
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await expect(page.getByTestId('mp-roster')).toContainText('Hosty');
  await page.getByTestId('mp-mode-deathmatch').click();
  await expect(page.getByTestId('mp-internet')).not.toBeChecked();
  await page.getByTestId('mp-invite').click();
  const invite = await page.getByTestId('mp-invite-code').inputValue();
  expect(invite).toMatch(/^SFM1-I-/);

  // The guest has another game (a different version), with multiplayer on.
  const { ctx, page: guest } = await secondBrowser(browser);
  const guestErrors = collectErrors(guest);
  await guest.goto('/');
  await expect(guest.getByTestId('home')).toBeVisible();
  await guest.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Guest copy', 'starter-room');
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  await openMultiplayer(guest, 'Guesty', 'coop');
  await guest.getByTestId('mp-join-menu').click();
  await guest.getByTestId('mp-invite-input').fill(invite);
  await guest.getByTestId('mp-make-reply').click();
  const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 20_000 });
  expect(reply).toMatch(/^SFM1-R-/);

  // The host pastes the reply: connected. The guest gets the host's copy of the game.
  await page.getByTestId('mp-reply-input').fill(reply);
  await page.getByTestId('mp-connect').click();
  await expect(page.getByTestId('mp-roster')).toContainText('Guesty', { timeout: 30_000 });
  await expect(guest.getByTestId('mp-guest-ready')).toBeVisible({ timeout: 30_000 });
  await expect(guest.getByTestId('mp-guest-ready')).toContainText("host's version");
  await expect(guest.getByTestId('mp-roster')).toContainText('Hosty');
  await expect(page.getByTestId('mp-start-online')).toBeEnabled();

  // Start: both play the host's map.
  await page.getByTestId('mp-start-online').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await info(guest))?.online).toBe('guest');
  expect((await info(page))!.online).toBe('host');
  expect((await info(guest))!.fighters.map((f) => f.name).sort()).toEqual(['Guesty', 'Hosty']);

  // The host sees the guest move.
  const gs = await guest.evaluate(() => window.sfm.play.teleport(16.5, 10.5));
  await expect
    .poll(
      async () => {
        const g = (await info(page))!.fighters.find((f) => f.name === 'Guesty')!;
        return Math.hypot(g.x - gs.x, g.y - gs.y) < 0.3;
      },
      { timeout: 10_000 },
    )
    .toBe(true);

  // The guest shoots the host: the host is hurt.
  const hs = await page.evaluate(() => {
    window.sfm.play.teleport(10.5, 10.5);
    return window.sfm.play.face(0);
  });
  await expect
    .poll(
      async () => {
        const h = (await info(guest))!.fighters.find((f) => f.name === 'Hosty')!;
        return Math.hypot(h.x - hs.x, h.y - hs.y) < 0.3;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  // Deathmatch spawn protection (2 s from the start, Game settings → Multiplayer) is over first: shots before it do
  // nothing, as they should. (This passed only by luck of timing before: SPLIT-4.)
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.state()!)).stats.time, { timeout: 10_000 }).toBeGreaterThan(2.5);
  const before = (await page.evaluate(() => window.sfm.play.state()!)).health;
  await guest.evaluate(() => {
    window.sfm.play.face(180);
    for (let i = 0; i < 6; i++) window.sfm.play.fire(0.4);
  });
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.state()!)).health, { timeout: 10_000 }).toBeLessThan(before);

  // The guest leaves: the host's game goes on without them.
  await guest.getByTestId('play-pause').click();
  await guest.getByTestId('play-exit').click();
  await expect.poll(async () => (await info(page))!.fighters.find((f) => f.name === 'Guesty')!.left, { timeout: 15_000 }).toBe(true);
  await page.screenshot({ path: 'test-results/play-shots/mp-online-host.png' });
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});

test('online co-op: the guest’s shots kill the host’s enemy, and the guest reaching the exit ends the map for both', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await arena(page, 'Coop host');
  const dlg = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(20, 6, 'enemy_zombie', { angle: 180 });
    sfm.placeThing(23, 15, 'exit');
    // A dialogue that would pause a game on one computer.
    const d = sfm.addDialogue('Radio');
    const ask = sfm.addLine(d, 'Base here. Ready?');
    const go = sfm.addLine(d, 'Then go.', { next: 'end' });
    sfm.addChoice(d, ask, 'Ready', { goto: go });
    return d;
  });
  await openMultiplayer(page, 'Hosty', 'coop');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  await page.getByTestId('mp-invite').click();
  const invite = await page.getByTestId('mp-invite-code').inputValue();

  const { ctx, page: guest } = await secondBrowser(browser);
  const guestErrors = collectErrors(guest);
  await guest.goto('/');
  await expect(guest.getByTestId('home')).toBeVisible();
  await guest.evaluate(async () => {
    await window.sfm.newProject('Guest copy', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  await openMultiplayer(guest, 'Guesty', 'coop');
  await guest.getByTestId('mp-join-menu').click();
  await guest.getByTestId('mp-invite-input').fill(invite);
  await guest.getByTestId('mp-make-reply').click();
  const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 20_000 });
  await page.getByTestId('mp-reply-input').fill(reply);
  await page.getByTestId('mp-connect').click();
  await expect(guest.getByTestId('mp-guest-target')).toContainText('Co-op (one mission)', { timeout: 30_000 });
  await expect(page.getByTestId('mp-start-online')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('mp-start-online').click();
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await info(guest))?.online).toBe('guest');
  // Co-op players start near the Player Start.
  const h = (await info(page))!;
  const [a, b] = h.fighters;
  expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(4);

  // A dialogue on the host: everyone sees it, the game does not stop, and the host answers.
  expect(await page.evaluate((d) => window.sfm.play.talk(d), dlg)).toBe(true);
  expect(await guest.evaluate((d) => window.sfm.play.talk(d), dlg)).toBe(false);
  await expect(guest.getByTestId('dialogue-text')).toHaveText('Base here. Ready?', { timeout: 10_000 });
  await expect(guest.getByTestId('dialogue-choice-0')).toBeDisabled();
  await expect(guest.getByTestId('dialogue-host-picks')).toBeVisible();
  // The host can still move while the line is up.
  const moved = await page.evaluate(() => {
    const p = window.sfm.play;
    const a = p.state()!;
    const b = p.simulate({ strafe: 1 }, 0.4);
    return Math.hypot(b.x - a.x, b.y - a.y);
  });
  expect(moved).toBeGreaterThan(0.3);
  expect(await page.evaluate(() => window.sfm.play.choose(0))).toBe(true);
  await expect(guest.getByTestId('dialogue-text')).toHaveText('Then go.', { timeout: 10_000 });
  await page.evaluate(() => window.sfm.play.dialogueNext());
  await expect(guest.getByTestId('dialogue')).toBeHidden({ timeout: 10_000 });
  await expect(page.getByTestId('dialogue')).toBeHidden();

  // The guest walks up to the zombie and shoots it: the host's game counts it dead.
  await page.evaluate(() => window.sfm.play.teleport(6.5, 10.5));
  await guest.evaluate(() => {
    window.sfm.play.give('shotgun');
    window.sfm.play.teleport(16.5, 6.5);
    window.sfm.play.face(0);
  });
  await expect.poll(async () => (await info(guest))!.enemies, { timeout: 10_000 }).toBe(1);
  for (let i = 0; i < 12 && (await info(page))!.enemies > 0; i++) {
    await guest.evaluate(() => {
      window.sfm.play.setCondition(100, 100);
      window.sfm.play.face(0);
      window.sfm.play.fire(0.9);
    });
    await page.waitForTimeout(300);
  }
  expect((await info(page))!.enemies).toBe(0);
  await expect.poll(async () => (await info(page))!.status!.scores.find((l) => l.name === 'Guesty')!.kills).toBe(1);

  // The guest reaches the exit: the map is over for both.
  await guest.evaluate(() => {
    window.sfm.play.teleport(23.5, 15.5);
    window.sfm.play.simulate({}, 0.1);
  });
  await expect(page.getByTestId('match-over')).toBeVisible({ timeout: 10_000 });
  await expect(guest.getByTestId('match-over')).toBeVisible({ timeout: 10_000 });
  await expect(guest.getByTestId('match-wait')).toContainText('Hosty');
  await expect(page.getByTestId('match-again')).toBeVisible();
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});
