/**
 * CKQA (independent checkpoint bug hunter), round 3: co-op checkpoints in a REAL two-browser online game (WebRTC between
 * two browser contexts on this computer, invite and reply codes, the guest downloads the host's game), as
 * tests/e2e/mpx-online.spec.ts connects them. Spawn spots are SPWNQA's; this checks checkpoint STATE.
 *   COOP-09 a guest crossing a checkpoint makes it the team's on both screens; the guest dies and comes back there.
 *   COOP-08 a co-op campaign (two maps in an episode): the host reaches the exit, the guest waits for the host, both go
 *           on to map 2 with no checkpoint; a guest dying at once there does not come back at map 1's checkpoint.
 * Both maps: one room inside x 5..27, y 5..13, start (6, 8), exit (26, 12); map 1 has checkpoint 1 at x 10, map 2 has
 * checkpoints at x 12 and 18 (all at y 8).
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

const info = (page: Page) => page.evaluate(() => window.sfm.play.match());
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);
const whichMap = (page: Page) =>
  page.evaluate(() => {
    const xs = (window.sfm.play.state()?.checkpoints ?? []).map((c) => Math.floor(c.x)).sort((a, b) => a - b);
    return xs.join(',') === '10' ? 1 : xs.join(',') === '12,18' ? 2 : `unknown (${xs.join(',')})`;
  });
const stand = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      const p = window.sfm.play;
      p.teleport(x, y);
      return p.simulate({}, 0.2);
    },
    [x, y] as const,
  );

/** A guest walks there in real time (about 5 cells a second): the host only believes moves a player could make. */
async function walk(page: Page, x: number, y: number): Promise<void> {
  const from = await state(page);
  const n = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / 0.3));
  for (let i = 1; i <= n; i++) {
    await page.evaluate(
      ([x, y]) => {
        const p = window.sfm.play;
        p.teleport(x, y);
        p.simulate({}, 0.05);
      },
      [from.x + ((x - from.x) * i) / n, from.y + ((y - from.y) * i) / n] as const,
    );
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(300);
}

async function build(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('CKQA coop online', 'empty');
    const room = (cps: number[]) => {
      sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
      sfm.selectRoom(10, 8);
      sfm.setLight(85);
      sfm.select([]);
      sfm.placePlayerStart(6, 8, 0);
      for (const x of cps) sfm.placeThing(x, 8, 'checkpoint');
      sfm.placeThing(26, 12, 'exit');
    };
    const m1 = sfm.getLevel()!.id;
    room([10]);
    sfm.setMapTypes(m1, { campaign: true, coop: true });
    const m2 = sfm.newMap({ type: 'campaign', name: 'CKQA Coop 2', template: 'empty' }).id;
    room([12, 18]);
    sfm.setMapTypes(m2, { campaign: true, coop: true });
    sfm.story.addEpisode('CKQA Coop Episode', [m1, m2]);
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } } as never);
    sfm.switchMap(m1);
  });
}

async function openMultiplayer(page: Page, name: string, entry: 'coop' | 'join'): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(`title-${entry}`).click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill(name);
}
async function guestBrowser(browser: Browser, name: string) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const guest = await ctx.newPage();
  await guest.goto('/');
  await expect(guest.getByTestId('home')).toBeVisible();
  await guest.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await guest.evaluate(async () => {
    await window.sfm.newProject('Guest copy', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } } as never);
  });
  await openMultiplayer(guest, name, 'join');
  return { ctx, guest };
}
async function inviteFromMenu(page: Page): Promise<string> {
  await page.getByTestId('play-pause').click();
  await expect(page.getByTestId('mpx-menu')).toBeVisible();
  await page.getByTestId('mpx-invite').click();
  const code = await page.getByTestId('mpx-invite-code').inputValue({ timeout: 20_000 });
  expect(code).toMatch(/^SFM1-I-/);
  return code;
}
async function joinWith(page: Page, guest: Page, code: string): Promise<void> {
  await guest.getByTestId('mp-invite-input').fill(code);
  await guest.getByTestId('mp-make-reply').click();
  const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 20_000 });
  expect(reply).toMatch(/^SFM1-R-/);
  await page.getByTestId('mpx-reply-input').fill(reply);
  await page.getByTestId('mpx-connect').click();
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 40_000 });
  await expect.poll(async () => (await info(guest))?.online, { timeout: 20_000 }).toBe('guest');
}
/** The guest down and nobody coming: run its clock fast until it is back (as mpx-online does). */
async function guestDiesAndComesBack(guest: Page) {
  await guest.evaluate(() => window.sfm.play.damage(1000));
  await expect(guest.getByTestId('match-down')).toBeVisible({ timeout: 5000 });
  return guest.evaluate(() => {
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
}

test('online co-op campaign: a guest-reached checkpoint is the team checkpoint, the guest comes back there; map 2 starts with none', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  const seen: Record<string, unknown> = {};
  await build(page);
  await openMultiplayer(page, 'Hosty', 'coop');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-campaign').click();
  await page.getByTestId('mp-start-online').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(async () => (await info(page))?.online, { timeout: 20_000 }).toBe('host');
  expect(await whichMap(page)).toBe(1);

  const code = await inviteFromMenu(page);
  const { ctx, guest } = await guestBrowser(browser, 'Guesty');
  const guestErrors = collectErrors(guest);
  await joinWith(page, guest, code);
  await page.getByTestId('play-resume').click();
  expect(await whichMap(guest)).toBe(1);
  expect((await state(guest)).checkpoint).toBe(0);

  // COOP-09: the guest (not the host) crosses checkpoint 1: both screens say checkpoint 1.
  await walk(guest, 10.5, 8.5);
  await expect.poll(async () => (await state(page)).checkpoint, { timeout: 15_000 }).toBe(1);
  await expect.poll(async () => (await state(guest)).checkpoint, { timeout: 15_000 }).toBe(1);
  // The guest walks on, dies, nobody revives: back at checkpoint 1, and the host agrees where they are.
  await walk(guest, 20.5, 8.5);
  const back = await guestDiesAndComesBack(guest);
  seen.guestBack = { x: back.x, y: back.y, dead: back.dead, checkpoint: back.checkpoint };
  expect(back.dead).toBe(false);
  expect(Math.hypot(back.x - 10.5, back.y - 8.5)).toBeLessThan(1.5);
  await expect
    .poll(
      async () => {
        const g = (await info(page))!.fighters.find((f) => f.name === 'Guesty')!;
        return !g.dead && Math.hypot(g.x - back.x, g.y - back.y) < 1.5;
      },
      { timeout: 30_000 },
    )
    .toBe(true);

  // COOP-08: the host reaches the exit: map complete on both; the guest waits for the host; the host goes on.
  await stand(page, 26.5, 12.5);
  await expect(page.getByTestId('match-over')).toBeVisible({ timeout: 20_000 });
  await expect(guest.getByTestId('match-over')).toBeVisible({ timeout: 20_000 });
  await expect(guest.getByTestId('match-next')).toHaveCount(0);
  await expect(guest.getByTestId('match-wait')).toContainText('Waiting for Hosty');
  await expect(page.getByTestId('match-next')).toHaveText('Next map: CKQA Coop 2');
  await expect(page.getByTestId('match-next')).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId('match-next').click();
  await expect.poll(() => whichMap(page), { timeout: 30_000 }).toBe(2);
  await expect.poll(() => whichMap(guest), { timeout: 40_000 }).toBe(2);
  await expect.poll(async () => (await info(guest))?.online, { timeout: 20_000 }).toBe('guest');
  expect((await state(page)).checkpoint).toBe(0);
  expect((await state(guest)).checkpoint).toBe(0);
  // The host waits away from map 2's checkpoints; the guest dies at once: never at map 1's checkpoint, still none reached.
  await stand(page, 22.5, 11.5);
  await page.waitForTimeout(500);
  const back2 = await guestDiesAndComesBack(guest);
  const hostAt = await state(page);
  seen.map2Back = { x: back2.x, y: back2.y, dead: back2.dead, checkpoint: back2.checkpoint, host: { x: hostAt.x, y: hostAt.y } };
  // Round 3's straight walk from here to pad 1 (x 12): how near it went to pad 2 (x 18). The game takes a pad within 1.5
  // cells with a clear line (CHECKPOINT_NEAR; the host allows another player 1.9), so a pass that near takes pad 2.
  const seg = (ax: number, ay: number, bx: number, by: number, px: number, py: number) => {
    const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    return Math.hypot(ax + (bx - ax) * t - px, ay + (by - ay) * t - py);
  };
  seen.round3PathToPad2 = +seg(back2.x, back2.y, 12.5, 8.5, 18.5, 8.5).toFixed(2);
  console.log('CKQA coop online (map 2 comeback):', JSON.stringify(seen));
  expect(back2.dead).toBe(false);
  expect(back2.checkpoint).toBe(0);
  expect(Math.hypot(back2.x - 10.5, back2.y - 8.5)).toBeGreaterThan(1.5);
  // The host's own wait for the guest to be up again runs in real time.
  await expect.poll(async () => !(await info(page))!.fighters.find((f) => f.name === 'Guesty')!.dead, { timeout: 30_000 }).toBe(true);
  // Map 2's own checkpoint, reached by the guest: the team's on both screens.
  // This time the long way round, never within 3.5 cells of pad 2: along the south wall (y 12) to x 12, then north.
  await walk(guest, back2.x, 12.5);
  await walk(guest, 12.5, 12.5);
  expect((await state(guest)).checkpoint).toBe(0);
  await walk(guest, 12.5, 8.5);
  await expect.poll(async () => (await state(page)).checkpoint, { timeout: 15_000 }).toBe(1);
  await expect.poll(async () => (await state(guest)).checkpoint, { timeout: 15_000 }).toBe(1);
  console.log('CKQA coop online:', JSON.stringify(seen));
  test.info().annotations.push({ type: 'ckqa', description: JSON.stringify(seen) });
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});
