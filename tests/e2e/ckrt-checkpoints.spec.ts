/**
 * CKRT (checkpoint respawn and game state, owner checkpoint spec): the pause menu's "Restart level" and "Restart from
 * checkpoint N" (the owner's request), "Prevent resource softlocks" in Game settings played for real, and a real
 * two-browser co-op game where the guest (not the host) reaches the checkpoint (CKP-1), and Persistent World Respawn
 * (blocks 5 and 6): switched in the pause menu, and in an exported game with Continue. The state contract is
 * .agents/ckpt/state-contract.md; the headless tests are src/runtime/checkpointRespawn.test.ts.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

// Two browsers on one computer: plain local addresses (not private mDNS names), so they find each other without a network.
test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);
const info = (page: Page) => page.evaluate(() => window.sfm.play.match());

/** One long room (inside x 5..26, y 5..12): start 6,8 facing east, checkpoint 1 at 10,8, checkpoint 2 at 16,8 facing south, a shotgun at 20,8, the exit at 26,12. */
async function course(page: Page, name = 'Checkpoint course'): Promise<void> {
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
    sfm.selectRoom(10, 8);
    sfm.setLight(85);
    sfm.select([]);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(10, 8, 'checkpoint');
    sfm.placeThing(16, 8, 'checkpoint', { angle: 90 });
    sfm.placeThing(20, 8, 'weapon_shotgun');
    sfm.placeThing(26, 12, 'exit');
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function playing(page: Page): Promise<void> {
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

/** Stand on a spot for a moment (game time held). */
const stand = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      const p = window.sfm.play;
      p.teleport(x, y);
      return p.simulate({}, 0.1);
    },
    [x, y] as const,
  );

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
});

test('pause menu: "Restart from checkpoint 2" brings the game back as it was there; "Restart level" goes back to the start', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await course(page);
  await playing(page);
  // Before any checkpoint: Restart level only.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await expect(page.getByTestId('play-restart')).toHaveText(/Restart level/);
  await expect(page.getByTestId('play-restart-checkpoint')).toHaveCount(0);
  await page.getByTestId('play-resume').click();

  await stand(page, 10.5, 8.5);
  await page.evaluate(() => window.sfm.play.damage(30));
  const at2 = await stand(page, 16.5, 8.5);
  expect(at2.checkpoint).toBe(2);
  expect((await stand(page, 20.5, 8.5)).owned).toContain('shotgun');
  await stand(page, 24.5, 11.5);

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  const back = page.getByTestId('play-restart-checkpoint');
  await expect(back).toHaveText(/Restart from checkpoint 2/);
  await page.screenshot({ path: 'test-results/play-shots/ckrt-pause-menu.png' });
  await back.click();
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  const s = await state(page);
  expect(s.dead).toBe(false);
  expect(s.checkpoint).toBe(2);
  expect(Math.hypot(s.x - 16.5, s.y - 8.5)).toBeLessThan(0.05);
  expect(Math.round(s.yaw)).toBe(90);
  expect(s.health).toBe(at2.health);
  expect(s.owned).not.toContain('shotgun');
  // The shotgun lies there again, once.
  expect(s.pickups.filter((p) => p.type === 'weapon_shotgun' && !p.taken)).toHaveLength(1);

  // Restart level: the start of the map, no checkpoint, and the menu has no checkpoint button any more.
  await page.keyboard.press('Escape');
  await page.getByTestId('play-restart').click();
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  const fresh = await state(page);
  expect(fresh.checkpoint).toBe(0);
  expect(Math.hypot(fresh.x - 6.5, fresh.y - 8.5)).toBeLessThan(0.05);
  expect(fresh.checkpoints.every((c) => !c.lit)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-restart-checkpoint')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Prevent resource softlocks: on for a new game (back at a checkpoint with half health); switched off in Game settings, as before', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await course(page);
  expect(await page.evaluate(() => window.sfm.gameSettings().preventResourceSoftlocks)).toBe(true);
  await playing(page);
  await stand(page, 10.5, 8.5);
  await page.evaluate(() => window.sfm.play.damage(95));
  expect((await stand(page, 16.5, 8.5)).health).toBe(5);
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead-checkpoint')).toBeEnabled({ timeout: 10_000 });
  await page.getByTestId('play-dead-checkpoint').click();
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
  expect((await state(page)).health).toBe(50);
  expect((await state(page)).owned).toContain('knife');

  // Game settings → Prevent resource softlocks, off (the real switch); it is kept.
  await page.evaluate(() => window.sfm.play.stop());
  await page.getByTestId('open-game-settings').click();
  const toggle = page.getByTestId('gs-prevent-softlocks');
  await expect(toggle).toBeChecked();
  await page.locator('label.toggle', { has: toggle }).click();
  await expect(toggle).not.toBeChecked();
  await page.getByTestId('game-settings-done').click();
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.preventResourceSoftlocks)).toBeUndefined();
  expect(await page.evaluate(() => window.sfm.gameSettings().preventResourceSoftlocks)).toBe(false);
  await playing(page);
  await stand(page, 10.5, 8.5);
  await page.evaluate(() => window.sfm.play.damage(95));
  await stand(page, 16.5, 8.5);
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead-checkpoint')).toBeEnabled({ timeout: 10_000 });
  await page.getByTestId('play-dead-checkpoint').click();
  expect((await state(page)).health).toBe(5);
  // The API switch, with a plain error for a wrong value.
  await page.evaluate(() => window.sfm.play.stop());
  await page.evaluate(() => window.sfm.setGameSettings({ preventResourceSoftlocks: true }));
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.preventResourceSoftlocks)).toBe(true);
  const bad = await page.evaluate(() => {
    try {
      window.sfm.setGameSettings({ preventResourceSoftlocks: 'yes' as never });
      return '';
    } catch (e) {
      return String((e as Error).message);
    }
  });
  expect(bad).toContain('preventResourceSoftlocks must be true or false');
  expect(errors).toEqual([]);
});

test('pause menu: Checkpoints, Normal or Persistent World Respawn, switched during play; the next death follows it, the project is untouched', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await course(page);
  await playing(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-respawn-normal')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('play-respawn-persistent').click();
  await expect(page.getByTestId('play-respawn-persistent')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('play-respawn-normal')).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({ path: 'test-results/play-shots/ckrt-pause-respawn.png' });
  await page.getByTestId('play-resume').click();
  // Switching is not a death or a restart: the player is where they were.
  expect(Math.hypot((await state(page)).x - 6.5, (await state(page)).y - 8.5)).toBeLessThan(0.05);

  await stand(page, 10.5, 8.5);
  expect((await stand(page, 16.5, 8.5)).checkpoint).toBe(2);
  expect((await stand(page, 20.5, 8.5)).owned).toContain('shotgun');
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead-checkpoint')).toBeEnabled({ timeout: 10_000 });
  await page.getByTestId('play-dead-checkpoint').click();
  let s = await state(page);
  // Persistent: back at checkpoint 2 with the shotgun still in hand and not lying there again.
  expect([s.dead, s.checkpoint, s.health]).toEqual([false, 2, 100]);
  expect(Math.hypot(s.x - 16.5, s.y - 8.5)).toBeLessThan(0.05);
  expect(s.owned).toContain('shotgun');
  expect(s.pickups.filter((p) => p.type === 'weapon_shotgun' && !p.taken)).toHaveLength(0);

  // Back to Normal: the next death goes back to checkpoint 2 as kept (the shotgun was kept at the Persistent death).
  await page.keyboard.press('Escape');
  await page.getByTestId('play-respawn-normal').click();
  await page.getByTestId('play-resume').click();
  await page.evaluate(() => window.sfm.play.damage(40));
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead-checkpoint')).toBeEnabled({ timeout: 10_000 });
  await page.getByTestId('play-dead-checkpoint').click();
  s = await state(page);
  expect([s.dead, s.checkpoint, s.health]).toEqual([false, 2, 100]);
  expect(s.owned).toContain('shotgun');
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.checkpointRespawn)).toBeUndefined();
  expect(errors).toEqual([]);
});

test('Persistent World Respawn in an exported game: the world kept after dying, the player’s switch kept by Continue', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const out = resolve('.agents/ckpt/exports');
  mkdirSync(out, { recursive: true });
  await course(page, 'Persistent course');
  await page.evaluate(() => window.sfm.setGameSettings({ checkpointRespawn: 'persistent' }));
  expect(await page.evaluate(() => window.sfm.gameSettings().checkpointRespawn)).toBe('persistent');
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(out, 'Persistent course.html');
  await download.saveAs(file);

  const ctx = await browser.newContext({ viewport: { width: 1600, height: 940 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  await stand(game, 10.5, 8.5);
  expect((await stand(game, 16.5, 8.5)).checkpoint).toBe(2);
  expect((await stand(game, 20.5, 8.5)).owned).toContain('shotgun');
  await game.evaluate(() => window.sfm.play.damage(1000));
  await expect(game.getByTestId('play-dead-checkpoint')).toBeEnabled({ timeout: 10_000 });
  await game.getByTestId('play-dead-checkpoint').click();
  expect((await state(game)).owned).toContain('shotgun');
  await game.keyboard.press('Escape');
  await expect(game.getByTestId('play-respawn-persistent')).toHaveAttribute('aria-pressed', 'true');
  await game.getByTestId('play-respawn-normal').click();
  await game.getByTestId('play-resume').click();

  // Leave and come back: Continue at checkpoint 2, the world as kept at the death, and the player's own switch (Normal).
  await game.reload();
  await expect(game.getByTestId('title-continue')).toBeVisible();
  await game.getByTestId('title-continue').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  const resumed = await state(game);
  expect(resumed.checkpoint).toBe(2);
  expect(resumed.owned).toContain('shotgun');
  await game.keyboard.press('Escape');
  await expect(game.getByTestId('play-respawn-normal')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
  await ctx.close();
});

// ---------------------------------------------------------------- two real browsers (WebRTC on this computer)

/** One big room (inside x 5…25, y 5…17), multiplayer on, checkpoint 1 at 16,10 and checkpoint 2 at 22,15. */
async function coopMap(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Co-op checkpoints', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 });
    sfm.placePlayerStart(6, 10, 0);
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
    sfm.placeThing(16, 10, 'checkpoint');
    sfm.placeThing(22, 15, 'checkpoint', { angle: 180 });
    sfm.placeThing(24, 6, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function guestBrowser(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const guest = await ctx.newPage();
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
  await guest.getByTestId('mp-name').fill('Guesty');
  return { ctx, guest };
}

test('co-op, two real browsers: the guest reaches the checkpoints, the host makes them the team’s, and the guest comes back there', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await coopMap(page);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-coop').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill('Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  await page.getByTestId('mp-start-online').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(async () => (await info(page))?.online, { timeout: 20_000 }).toBe('host');

  // Invite from the in-game menu; the guest joins.
  await page.getByTestId('play-pause').click();
  await page.getByTestId('mpx-invite').click();
  const code = await page.getByTestId('mpx-invite-code').inputValue({ timeout: 20_000 });
  const { ctx, guest } = await guestBrowser(browser);
  const guestErrors = collectErrors(guest);
  await guest.getByTestId('mp-invite-input').fill(code);
  await guest.getByTestId('mp-make-reply').click();
  const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 20_000 });
  await page.getByTestId('mpx-reply-input').fill(reply);
  await page.getByTestId('mpx-connect').click();
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 40_000 });
  await expect.poll(async () => (await info(guest))?.online, { timeout: 20_000 }).toBe('guest');
  await page.getByTestId('play-resume').click();

  const lit = (p: Page) => p.evaluate(() => window.sfm.play.state()!.checkpoints.filter((c) => c.lit).map((c) => c.n));
  // The host stays at the start; the guest walks onto checkpoint 1, then 2.
  await page.evaluate(() => window.sfm.play.teleport(6.5, 10.5));
  for (const [x, y, n] of [
    [16.5, 10.5, [1]],
    [22.5, 15.5, [1, 2]],
  ] as const) {
    await guest.evaluate(
      async ([x, y]) => {
        const p = window.sfm.play;
        const s = p.state()!;
        // Walk there at a run, a step at a time (the host follows the guest's moves).
        for (let i = 1; i <= 20; i++) {
          p.teleport(s.x + ((x - s.x) * i) / 20, s.y + ((y - s.y) * i) / 20);
          await new Promise((r) => setTimeout(r, 60));
        }
      },
      [x, y] as const,
    );
    await expect.poll(() => lit(page), { timeout: 15_000 }).toEqual(n);
    await expect.poll(() => lit(guest), { timeout: 15_000 }).toEqual(n);
  }
  await expect(guest.getByTestId('play-message')).toContainText('Checkpoint 2');

  // Back over checkpoint 1: still 2 for both.
  await guest.evaluate(() => window.sfm.play.teleport(16.5, 10.5));
  await page.waitForTimeout(1500);
  expect(await lit(page)).toEqual([1, 2]);

  // The guest dies far from both: after the wait it comes back at checkpoint 2, and the host takes it there.
  await guest.evaluate(() => window.sfm.play.teleport(8.5, 15.5));
  await page.waitForTimeout(800);
  await guest.evaluate(() => window.sfm.play.damage(1000));
  const back = await guest.evaluate(async () => {
    const p = window.sfm.play;
    for (let i = 0; i < 80 && p.state()!.dead; i++) {
      p.simulate({}, 0.5);
      try {
        if (p.state()!.dead) p.respawn();
      } catch {
        /* not yet */
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    return p.state()!;
  });
  expect(back.dead).toBe(false);
  expect(Math.hypot(back.x - 22.5, back.y - 15.5)).toBeLessThan(2.6);
  await expect
    .poll(
      async () => {
        const g = (await info(page))!.fighters.find((f) => f.name === 'Guesty')!;
        return !g.dead && Math.hypot(g.x - 22.5, g.y - 15.5) < 2.6;
      },
      { timeout: 40_000 },
    )
    .toBe(true);
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});
