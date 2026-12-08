/**
 * MPH: the team objectives in the real game.
 *  - King of the Hill with bots on a generated team map: the hill marker is used, bots go and hold it, the team score is
 *    hill points, the HUD says who holds it and which way it is.
 *  - King of the Hill online (two browsers, invite codes, no server): the host picks it in Match rules, the guest
 *    standing on the hill scores for their team on the host, the guest's screen shows the host's hill, and both see
 *    the same end.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.use({ actionTimeout: 30_000, launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

const info = (page: Page) => page.evaluate(() => window.sfm.play.match());

async function fresh(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async (name) => window.sfm.newProject(name, 'empty'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function bots(page: Page, n: number): Promise<void> {
  await page.evaluate(() => window.sfm.setMultiplayer(true));
  expect(await page.evaluate((n) => window.sfm.play.testMultiplayer({ mode: 'team', bots: n }), n)).toBe(true);
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

test('King of the Hill with 5 bots on a generated team map: they go to the hill and score by holding it', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await fresh(page, 'MPH hill');
  const r = await page.evaluate(() => window.sfm.generateMap({ mode: 'team', size: 'small', theme: 'military', code: 'MPHK-0001', music: false }));
  expect(r?.ok).toBe(true);
  const marker = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'mp_hill') ?? null);
  expect(marker).not.toBeNull();
  await page.evaluate(() =>
    window.sfm.setGameSettings({ multiplayer: { team: { goal: 'hill', hillScore: 0, fragLimit: 0, timeLimit: 0, spawnProtection: 0 } } } as never),
  );
  await bots(page, 5);
  const st0 = (await info(page))!.status!;
  expect(st0.goal).toBe('hill');
  // The hill is where the marker is.
  const zone = st0.objectives!.zones[0];
  expect(Math.hypot(zone.x - marker!.x, zone.y - marker!.y)).toBeLessThan(0.01);
  // The HUD says who holds it and which way it is.
  await expect(page.getByTestId('match-objective-hill-0')).toContainText(/The hill: .* m /);
  // Play 90 seconds (the player out of the way): bots get there and hold it.
  let inside = 0;
  for (let t = 0; t < 90; t += 3) {
    const st = await page.evaluate(() => {
      const p = window.sfm.play;
      p.setCondition(300, 200);
      p.simulate({}, 3);
      return p.match()!.status!;
    });
    const z = st.objectives!.zones[0];
    inside += z.inside[0] + z.inside[1] > 0 ? 1 : 0;
  }
  const st = (await info(page))!.status!;
  console.log('hill', JSON.stringify({ scores: st.teamScores, samples: inside, zone: st.objectives!.zones[0] }));
  expect(inside).toBeGreaterThan(10);
  expect(st.teamScores[0] + st.teamScores[1]).toBeGreaterThan(10);
  // Standing on it: "here".
  await page.evaluate(({ x, y }) => window.sfm.play.teleport(x, y), { x: zone.x, y: zone.y });
  await page.evaluate(() => window.sfm.play.simulate({}, 0.6));
  await expect(page.getByTestId('match-objective-hill-0')).toContainText('here');
  expect(errors).toEqual([]);
});

test('Domination with 5 bots on a generated team map: three points, taken and held; you take one by standing on it', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await fresh(page, 'MPH points');
  const r = await page.evaluate(() => window.sfm.generateMap({ mode: 'team', size: 'small', theme: 'scifi', code: 'MPHP-0001', music: false }));
  expect(r?.ok).toBe(true);
  const marks = await page.evaluate(() =>
    window.sfm
      .getLevel()!
      .floors[0].things.filter((t) => t.type === 'mp_point')
      .map((t) => ({ x: t.x, y: t.y })),
  );
  expect(marks.length).toBe(3);
  await page.evaluate(() =>
    window.sfm.setGameSettings({ multiplayer: { team: { goal: 'points', pointScore: 0, fragLimit: 0, timeLimit: 0, spawnProtection: 0 } } } as never),
  );
  await bots(page, 5);
  const st0 = (await info(page))!.status!;
  expect(st0.goal).toBe('points');
  expect(st0.objectives!.zones.map((z) => [z.x, z.y])).toEqual(marks.map((m) => [m.x, m.y]));
  await expect(page.getByTestId('match-objective-points-0')).toContainText('Point A: nobody holds it');
  // 90 seconds: bots take points; the team scores are point-seconds held.
  let owned = 0;
  for (let t = 0; t < 90; t += 3) {
    const st = await page.evaluate(() => {
      const p = window.sfm.play;
      p.setCondition(300, 200);
      p.simulate({}, 3);
      return p.match()!.status!;
    });
    owned += st.objectives!.zones.filter((z) => z.owner !== -1).length;
  }
  const st = (await info(page))!.status!;
  console.log('points', JSON.stringify({ scores: st.teamScores, owned, zones: st.objectives!.zones.map((z) => [z.owner, z.turn.toFixed(2)]) }));
  expect(owned).toBeGreaterThan(20);
  expect(st.teamScores[0] + st.teamScores[1]).toBeGreaterThan(30);
  // You stand on a point nobody of the other team is on: in a few seconds your team has it.
  const me = st.scores.find((l) => !l.bot)!;
  const target = st.objectives!.zones.find((z) => z.owner !== me.team && z.inside[1 - me.team] === 0) ?? st.objectives!.zones[0];
  // Taken, unless the other team's bots keep coming onto it (then it is contested and stops turning).
  const seen: string[] = [];
  let took = false;
  let fought = false;
  for (let k = 0; k < 20 && !took; k++) {
    const z = await page.evaluate(
      ({ x, y, id }) => {
        const p = window.sfm.play;
        p.teleport(x, y);
        p.setCondition(300, 200);
        p.simulate({}, 1);
        return p.match()!.status!.objectives!.zones.find((q) => q.id === id)!;
      },
      { x: target.x, y: target.y, id: target.id },
    );
    seen.push(`${z.owner}/${z.turn.toFixed(2)}/${z.inside.join('-')}${z.contested ? 'c' : ''}`);
    expect(z.inside[me.team], 'you count as inside the point you stand on').toBeGreaterThan(0);
    took = z.owner === me.team;
    fought ||= z.contested;
  }
  expect(took || fought, seen.join(' ')).toBe(true);
  expect(errors).toEqual([]);
});

/** An empty project with one big room (inside x 5…24, y 5…16), multiplayer on, starts, a hill and weapons placed. */
async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 });
    sfm.placePlayerStart(6, 10, 0);
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, team: { autoBalance: true, spawnProtection: 0 } } } as never);
    sfm.placeThing(6, 6, 'start_red', { angle: 0 });
    sfm.placeThing(6, 15, 'start_red', { angle: 0 });
    sfm.placeThing(23, 6, 'start_blue', { angle: 180 });
    sfm.placeThing(23, 15, 'start_blue', { angle: 180 });
    sfm.placeThing(15, 10, 'mp_hill');
    sfm.placeThing(8, 10, 'flag_red');
    sfm.placeThing(21, 10, 'flag_blue');
    sfm.placeThing(10, 7, 'weapon_shotgun');
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function openMultiplayer(page: Page, name: string, menu: 'multiplayer' | 'coop' = 'multiplayer'): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(`title-${menu}`).click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill(name);
}

async function secondBrowser(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  return { ctx, page };
}

test('King of the Hill online: the guest holding the hill scores on the host, and both see the hill and the end', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page, 'Hill host');
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-team').click();
  // Match rules: play for the hill, to 6 points.
  await page.getByTestId('mp-rules').locator('summary').click();
  await page.getByTestId('mp-rule-goal').selectOption('hill');
  await expect(page.getByTestId('mp-rule-goal-note')).toContainText('Hold the hill');
  await page.getByTestId('mp-rule-score').fill('6');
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
  await expect(page.getByTestId('mp-roster')).toContainText('Guesty', { timeout: 30_000 });
  await expect(guest.getByTestId('mp-guest-ready')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('mp-start-online').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await info(guest))?.online).toBe('guest');

  // The guest sees the host's hill (nobody on it yet).
  await expect(guest.getByTestId('match-objective-hill-0')).toContainText('nobody holds it', { timeout: 15_000 });
  const guestTeam = (await info(page))!.status!.scores.find((l) => l.name === 'Guesty')!.team;
  // The host keeps off it; the guest walks onto it: their team holds it on the host and scores.
  await page.evaluate(() => window.sfm.play.teleport(6.5, 6.5));
  await guest.evaluate(() => window.sfm.play.teleport(15.5, 10.5));
  await expect.poll(async () => (await info(page))!.status!.objectives!.zones[0].owner, { timeout: 15_000 }).toBe(guestTeam);
  await expect(guest.getByTestId('match-objective-hill-0')).toContainText(guestTeam === 0 ? 'Red holds it' : 'Blue holds it', { timeout: 10_000 });
  // Six seconds alone on it: the guest's team wins, and both see the same end.
  await expect.poll(async () => (await info(page))!.status!.phase, { timeout: 30_000 }).toBe('over');
  const result = (await info(page))!.status!.result!;
  expect(result).toContain(`${guestTeam === 0 ? 'Red' : 'Blue'} team wins, 6 points to 0`);
  await expect(guest.getByTestId('match-result')).toContainText(guestTeam === 0 ? 'Red team wins' : 'Blue team wins', { timeout: 15_000 });
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});

/** Host and guest connected in a team match with these rules (set on the host's Match rules); both playing. */
async function online(page: Page, browser: Browser, goal: string, score: string) {
  await arena(page, `${goal} host`);
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-team').click();
  await page.getByTestId('mp-rules').locator('summary').click();
  await page.getByTestId('mp-rule-goal').selectOption(goal);
  await page.getByTestId('mp-rule-score').fill(score);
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
  await expect(page.getByTestId('mp-roster')).toContainText('Guesty', { timeout: 30_000 });
  await expect(guest.getByTestId('mp-guest-ready')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('mp-start-online').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await info(guest))?.online).toBe('guest');
  return { ctx, guest, guestErrors };
}

test('Capture the Flag online: take, drop, send home and capture agree on host and guest', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  const { ctx, guest, guestErrors } = await online(page, browser, 'flag', '1');
  const host = (await info(page))!;
  const hostTeam = host.status!.scores.find((l) => l.name === 'Hosty')!.team;
  const guestTeam = host.status!.scores.find((l) => l.name === 'Guesty')!.team;
  // Auto-balance: one each.
  expect(hostTeam + guestTeam).toBe(1);
  const flagAt = (team: number) => (team === 0 ? { x: 8.5, y: 10.5 } : { x: 21.5, y: 10.5 });
  const hostSlot = host.fighters.find((f) => f.name === 'Hosty')!.slot;
  const guestFlag = () => page.evaluate((t) => window.sfm.play.match()!.status!.objectives!.flags.find((f) => f.team === t)!, guestTeam);
  // Both see two flags at base.
  await expect(guest.getByTestId(`match-objective-flag${guestTeam}`)).toContainText('Your flag: at base', { timeout: 15_000 });
  // 1. The host takes the guest's flag: the guest is told who has it.
  await guest.evaluate(() => window.sfm.play.teleport(15.5, 14.5));
  await page.evaluate(({ x, y }) => window.sfm.play.teleport(x, y), flagAt(guestTeam));
  await expect.poll(async () => (await guestFlag()).carrier, { timeout: 10_000 }).toBe(hostSlot);
  await expect(guest.getByTestId(`match-objective-flag${guestTeam}`)).toContainText('carried by Hosty', { timeout: 10_000 });
  // 2. The host carries it to the middle and dies there: dropped where they fell.
  await page.evaluate(() => window.sfm.play.teleport(15.5, 7.5));
  await expect.poll(async () => Math.floor((await guestFlag()).x), { timeout: 10_000 }).toBe(15);
  await page.evaluate(() => {
    window.sfm.play.setCondition(1, 0);
    window.sfm.play.damage(500);
  });
  await expect.poll(async () => (await guestFlag()).state, { timeout: 10_000 }).toBe('dropped');
  await expect(guest.getByTestId(`match-objective-flag${guestTeam}`)).toContainText('dropped', { timeout: 10_000 });
  // 3. The guest touches their dropped flag: home.
  await guest.evaluate(() => window.sfm.play.teleport(15.5, 7.5));
  await expect.poll(async () => (await guestFlag()).state, { timeout: 10_000 }).toBe('home');
  await expect(guest.getByTestId(`match-objective-flag${guestTeam}`)).toContainText('Your flag: at base', { timeout: 10_000 });
  // 4. The guest takes the host's flag and brings it to their own: a capture, and with 1 to win, the end.
  const hostFlag = flagAt(hostTeam);
  await guest.evaluate(({ x, y }) => window.sfm.play.teleport(x, y), hostFlag);
  await expect(guest.getByTestId(`match-objective-flag${hostTeam}`)).toContainText('you have it', { timeout: 10_000 });
  await guest.evaluate(({ x, y }) => window.sfm.play.teleport(x, y), flagAt(guestTeam));
  await expect.poll(async () => (await info(page))!.status!.phase, { timeout: 15_000 }).toBe('over');
  const result = (await info(page))!.status!.result!;
  expect(result).toContain(`${guestTeam === 0 ? 'Red' : 'Blue'} team wins, 1 capture to 0`);
  await expect(guest.getByTestId('match-result')).toContainText(guestTeam === 0 ? 'Red team wins' : 'Blue team wins', { timeout: 15_000 });
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});

test('Domination online: no point markers, so the host places three; the guest takes one and both see it and the end', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  const { ctx, guest, guestErrors } = await online(page, browser, 'points', '4');
  const st = (await info(page))!.status!;
  const guestTeam = st.scores.find((l) => l.name === 'Guesty')!.team;
  // The arena has a hill and flags but no control points: the host picked three on the floor, the same on the guest.
  const zones = st.objectives!.zones;
  expect(zones.map((z) => z.name)).toEqual(['Point A', 'Point B', 'Point C']);
  await expect(guest.getByTestId('match-objective-points-0')).toContainText('Point A: nobody holds it', { timeout: 15_000 });
  // The host keeps to a corner; the guest stands on Point A: in 4 s it is theirs on the host, and on the guest's screen.
  await page.evaluate(() => window.sfm.play.teleport(5.5, 5.5));
  await guest.evaluate(({ x, y }) => window.sfm.play.teleport(x, y), { x: zones[0].x, y: zones[0].y });
  await expect.poll(async () => (await info(page))!.status!.objectives!.zones[0].owner, { timeout: 15_000 }).toBe(guestTeam);
  await expect(guest.getByTestId('match-objective-points-0')).toContainText(guestTeam === 0 ? 'Point A: Red has it' : 'Point A: Blue has it', {
    timeout: 10_000,
  });
  // One point held, four to win: the guest's team wins and both see the end.
  await expect.poll(async () => (await info(page))!.status!.phase, { timeout: 30_000 }).toBe('over');
  const result = (await info(page))!.status!.result!;
  expect(result).toContain(`${guestTeam === 0 ? 'Red' : 'Blue'} team wins, 4 points to 0 (Domination)`);
  await expect(guest.getByTestId('match-result')).toContainText(guestTeam === 0 ? 'Red team wins' : 'Blue team wins', { timeout: 15_000 });
  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});
