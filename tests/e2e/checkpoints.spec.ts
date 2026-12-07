/**
 * Checkpoints (Objects tab, key K): numbered 1, 2, 3… as placed; deleting one closes the gap (one undo step);
 * in the game, walking onto one lights it and saves the game there, only a higher number takes over, and the
 * death screen's first button goes back to it. Also in an exported game (offline, with Continue) and in co-op
 * with a bot.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, openTab, markMapsFor, titleButton } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? '.agents/checkpoints/shots';
mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });

/** The checkpoints on the map: "x,y" → number. */
const numbers = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      window.sfm
        .getLevel()!
        .floors.flatMap((f) => f.things)
        .filter((t) => t.type === 'checkpoint')
        .map((t) => [`${Math.floor(t.x)},${Math.floor(t.y)}`, t.props.order]),
    ),
  );

/**
 * One long room (inside x 5..26, y 5..12), the start at 6,8 facing east, checkpoint 1 at 10,8, checkpoint 2 at
 * 16,8 facing south, a shotgun at 20,8 (after checkpoint 2) and the exit at 26,12.
 */
async function course(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Checkpoint course', 'empty');
    sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
    sfm.selectRoom(10, 8);
    sfm.setLight(85);
    sfm.select([]);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(10, 8, 'checkpoint');
    sfm.placeThing(16, 8, 'checkpoint', { angle: 90 });
    sfm.placeThing(20, 8, 'weapon_shotgun');
    sfm.placeThing(26, 12, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function playing(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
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

test('placing checkpoints numbers them 1, 2, 3; deleting #2 makes #3 the new 2, in one undo step', async ({ page }) => {
  const errors = collectErrors(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Checkpoint numbers', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // The Checkpoint card in the Objects tab picks the Place Object tool with it.
  await openTab(page, 'objects');
  await page.getByTestId('thing-checkpoint').click();
  await expect(page.locator('[data-tool="thing"]')).toHaveAttribute('aria-pressed', 'true');
  const spots: [number, number][] = [
    [10, 6],
    [14, 6],
    [18, 6],
  ];
  for (const [i, [x, y]] of spots.entries()) {
    await clickCell(page, x, y);
    // The new one is selected: its Properties say its number.
    await expect(page.getByTestId('prop-checkpoint-name')).toHaveText(`Checkpoint ${i + 1}`);
  }
  expect(await numbers(page)).toEqual({ '10,6': 1, '14,6': 2, '18,6': 3 });
  // Zoomed to the room, so the labels can be read in the picture.
  await page.keyboard.press('0');
  await page.getByTestId('map-canvas').screenshot({ path: `${SHOTS}/map-labels-1-2-3.png` });

  // Select #2 and delete it: #3 becomes 2.
  await page.locator('[data-tool="select"]').click();
  await clickCell(page, 14, 6);
  await expect(page.getByTestId('prop-checkpoint-name')).toHaveText('Checkpoint 2');
  await page.keyboard.press('Delete');
  await expect.poll(() => numbers(page)).toEqual({ '10,6': 1, '18,6': 2 });
  await clickCell(page, 18, 6);
  await expect(page.getByTestId('prop-checkpoint-name')).toHaveText('Checkpoint 2');
  await page.getByTestId('map-canvas').screenshot({ path: `${SHOTS}/map-labels-after-delete.png` });

  // One undo puts #2 back and #3 back to 3.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(() => numbers(page)).toEqual({ '10,6': 1, '14,6': 2, '18,6': 3 });

  // A new number in Properties: the others make room. K picks checkpoints too.
  await clickCell(page, 18, 6);
  const order = page.getByTestId('prop-checkpoint-order').locator('input');
  await order.fill('1');
  await order.press('Enter');
  await expect.poll(() => numbers(page)).toEqual({ '18,6': 1, '10,6': 2, '14,6': 3 });
  await page.keyboard.press('Escape');
  await page.keyboard.press('k');
  await clickCell(page, 10, 10);
  await expect.poll(() => numbers(page)).toEqual({ '18,6': 1, '10,6': 2, '14,6': 3, '10,10': 4 });
  // The API gives the next number too.
  await page.evaluate(() => window.sfm.placeThing(14, 10, 'checkpoint'));
  expect((await numbers(page))['14,10']).toBe(5);
  expect(errors).toEqual([]);
});

test('in the game: checkpoints light up, only a higher one takes over, and dying goes back to it', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await course(page);
  await page.getByTestId('play-button').click();
  await playing(page);
  await page.evaluate(() => window.sfm.play.holdTime(true));

  // Checkpoint 1, then checkpoint 2 with 70 health.
  expect((await stand(page, 10.5, 8.5)).checkpoint).toBe(1);
  await expect(page.getByTestId('play-message')).toHaveText('Checkpoint 1');
  await page.evaluate(() => window.sfm.play.damage(30));
  const at2 = await stand(page, 16.5, 8.5);
  expect(at2.checkpoint).toBe(2);
  expect(at2.checkpoints.map((c) => [c.n, c.lit])).toEqual([
    [1, true],
    [2, true],
  ]);
  await expect(page.getByTestId('play-message')).toHaveText('Checkpoint 2');
  const health2 = at2.health;
  // A look back at both beacons, lit.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(22.5, 9.5);
    p.face(180, 0.12);
    p.simulate({}, 0.05);
  });
  await shot(page, 'game-markers-lit');

  // After checkpoint 2: the shotgun, then death.
  const armed = await stand(page, 20.5, 8.5);
  expect(armed.owned).toContain('shotgun');
  await page.evaluate(() => window.sfm.play.damage(1000));
  const back = page.getByTestId('play-dead-checkpoint');
  await expect(back).toBeVisible();
  await expect(back).toHaveText(/Back to Checkpoint 2/);
  await expect(back).toHaveClass(/btn-primary/);
  const order = await page
    .getByTestId('play-dead')
    .locator('button')
    .evaluateAll((b) => b.map((x) => x.getAttribute('data-testid')));
  expect(order).toEqual(['play-dead-checkpoint', 'play-dead-restart']);
  await expect(page.getByTestId('play-dead-restart')).toContainText('Restart the map');
  await expect(page.getByTestId('play-dead')).toContainText('to go back to checkpoint 2');
  await expect(back).toBeEnabled();
  await shot(page, 'death-screen-checkpoint');
  await back.click();
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
  const s = await page.evaluate(() => window.sfm.play.state()!);
  expect(s.dead).toBe(false);
  expect(Math.hypot(s.x - 16.5, s.y - 8.5)).toBeLessThan(0.05);
  // Facing the way checkpoint 2 points (south).
  expect(Math.round(s.yaw)).toBe(90);
  expect(s.health).toBe(health2);
  expect(s.owned).not.toContain('shotgun');
  expect(s.checkpoint).toBe(2);
  // The shotgun lies there again.
  expect((await stand(page, 20.5, 8.5)).owned).toContain('shotgun');

  // Back over checkpoint 1: still 2. Dying (Enter) goes back to 2.
  expect((await stand(page, 10.5, 8.5)).checkpoint).toBe(2);
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead-checkpoint')).toHaveText(/Back to Checkpoint 2/);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
  const again = await page.evaluate(() => window.sfm.play.state()!);
  expect(Math.hypot(again.x - 16.5, again.y - 8.5)).toBeLessThan(0.05);

  // Quick save (F5) and load (F9) still work; with a save the death screen has all three, the checkpoint first.
  await stand(page, 13.5, 10.5);
  await page.keyboard.press('F5');
  await expect(page.getByTestId('play-message')).toContainText('Game saved');
  await stand(page, 24.5, 6.5);
  await page.keyboard.press('F9');
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.state()!)).x).toBeCloseTo(13.5, 1);
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead-checkpoint')).toBeVisible();
  const three = await page
    .getByTestId('play-dead')
    .locator('button')
    .evaluateAll((b) => b.map((x) => x.getAttribute('data-testid')));
  expect(three).toEqual(['play-dead-checkpoint', 'play-dead-load', 'play-dead-restart']);
  await expect(page.getByTestId('play-dead-load')).not.toHaveClass(/btn-primary/);
  // F9 from the death screen loads the player's own save (made after checkpoint 2: it keeps it).
  await page.keyboard.press('F9');
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
  const loaded = await page.evaluate(() => window.sfm.play.state()!);
  expect(Math.hypot(loaded.x - 13.5, loaded.y - 10.5)).toBeLessThan(0.05);
  expect(loaded.checkpoint).toBe(2);

  // Restart the map: from the start, no checkpoint; the death screen is as before.
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead-restart')).toBeEnabled();
  await page.getByTestId('play-dead-restart').click();
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
  const fresh = await page.evaluate(() => window.sfm.play.state()!);
  expect(fresh.checkpoint).toBe(0);
  expect(Math.hypot(fresh.x - 6.5, fresh.y - 8.5)).toBeLessThan(0.05);
  expect(fresh.checkpoints.every((c) => !c.lit)).toBe(true);
  await page.evaluate(() => window.sfm.play.damage(1000));
  await expect(page.getByTestId('play-dead-restart')).toBeVisible();
  await expect(page.getByTestId('play-dead-checkpoint')).toHaveCount(0);
  await page.getByTestId('play-dead-restart').click();
  // Unlit markers at the start.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(7.5, 8.5);
    p.face(0, 0.12);
    p.simulate({}, 0.05);
  });
  await shot(page, 'game-markers-unlit');
  expect(errors).toEqual([]);
});

test('an exported game, offline: back to the checkpoint after dying, and Continue starts there', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const out = resolve('.agents/checkpoints/exports');
  mkdirSync(out, { recursive: true });
  await course(page);
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(out, 'Checkpoint course.html');
  await download.saveAs(file);

  const ctx = await browser.newContext({ viewport: { width: 1600, height: 940 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await playing(game);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  await stand(game, 10.5, 8.5);
  expect((await stand(game, 16.5, 8.5)).checkpoint).toBe(2);
  await expect(game.getByTestId('play-message')).toHaveText('Checkpoint 2');
  expect((await stand(game, 20.5, 8.5)).owned).toContain('shotgun');
  await game.evaluate(() => window.sfm.play.damage(1000));
  const back = game.getByTestId('play-dead-checkpoint');
  await expect(back).toHaveText(/Back to Checkpoint 2/);
  await expect(back).toBeEnabled();
  await back.click();
  const s = await game.evaluate(() => window.sfm.play.state()!);
  expect(Math.hypot(s.x - 16.5, s.y - 8.5)).toBeLessThan(0.05);
  expect(s.owned).not.toContain('shotgun');

  // Leave and come back: Continue starts at checkpoint 2.
  await game.reload();
  await expect(game.getByTestId('title-continue')).toBeVisible();
  await game.getByTestId('title-continue').click();
  await playing(game);
  const resumed = await game.evaluate(() => window.sfm.play.state()!);
  expect(resumed.checkpoint).toBe(2);
  expect(Math.hypot(resumed.x - 16.5, resumed.y - 8.5)).toBeLessThan(0.05);
  await game.evaluate(() => window.sfm.play.damage(1000));
  await expect(game.getByTestId('play-dead-checkpoint')).toHaveText(/Back to Checkpoint 2/);
  await shot(game, 'exported-death-screen');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('co-op with a bot: a player who dies comes back at the highest checkpoint reached', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await course(page);
  // Down, not out off: the bot would revive the player where they fell (tests/e2e/mpx-revive.spec.ts covers that).
  await page.evaluate(() => window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, coop: { revive: false } } }));
  // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
  await markMapsFor(page, 'coop');
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(titleButton('coop')).click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill('Tester');
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  const mission = page.getByTestId('mp-mission');
  if (await mission.count()) await mission.click();
  await page.getByTestId('mp-bots').fill('1');
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await playing(page);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  expect((await page.evaluate(() => window.sfm.play.match()))?.mode).toBe('coop');
  await stand(page, 10.5, 8.5);
  const at2 = await stand(page, 16.5, 8.5);
  expect(at2.checkpoint).toBe(2);
  await stand(page, 8.5, 6.5);
  await page.evaluate(() => window.sfm.play.damage(1000));
  // The co-op wait, then back: at checkpoint 2, not the start.
  const back = await page.evaluate(() => {
    const p = window.sfm.play;
    for (let i = 0; i < 40 && p.state()!.dead; i++) {
      p.simulate({}, 0.5);
      if (p.state()!.dead) {
        try {
          p.respawn();
        } catch {
          /* not yet */
        }
      }
    }
    return p.state()!;
  });
  expect(back.dead).toBe(false);
  expect(Math.hypot(back.x - 16.5, back.y - 8.5)).toBeLessThan(0.6);
  expect(errors).toEqual([]);
});
