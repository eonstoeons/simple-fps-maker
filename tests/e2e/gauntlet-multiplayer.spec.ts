/**
 * Online multiplayer under strain, between real browsers:
 *   co-op: what a guest does (levers, step-on lifts, areas, pickups, health
 *     stations, artifact keys) and what the host's map events do (light, hide)
 *     are the same on both computers;
 *   a buggy or cheating guest: bad messages, poisoned numbers, items from
 *     across the map and host-only events change nothing on the host;
 *   the menu: cancelling a join frees it, and leaving it closes connections.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

// Two browsers on one computer: plain local addresses (not mDNS names), so they find each other without a network.
test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

type St = NonNullable<Awaited<ReturnType<typeof st>>>;
const st = (page: Page) => page.evaluate(() => window.sfm.play.state());
const match = (page: Page) => page.evaluate(() => window.sfm.play.match());

async function openMultiplayer(page: Page, name: string) {
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-multiplayer').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill(name);
}

/** A second browser joins the host's game (its own project is another one: it gets the host's copy). */
async function connectGuest(page: Page, browser: Browser, init?: () => void) {
  await page.getByTestId('mp-invite').click();
  const invite = await page.getByTestId('mp-invite-code').inputValue({ timeout: 15_000 });
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  if (init) await ctx.addInitScript(init);
  const guest = await ctx.newPage();
  await guest.goto('/');
  await expect(guest.getByTestId('home')).toBeVisible();
  await guest.evaluate(async () => {
    await window.sfm.newProject('Guest copy', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  await openMultiplayer(guest, 'Guesty');
  await guest.getByTestId('mp-join-menu').click();
  await guest.getByTestId('mp-invite-input').fill(invite);
  await guest.getByTestId('mp-make-reply').click();
  const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 20_000 });
  await page.getByTestId('mp-reply-input').fill(reply);
  await page.getByTestId('mp-connect').click();
  await expect(guest.getByTestId('mp-guest-ready')).toBeVisible({ timeout: 30_000 });
  return { ctx, guest };
}

async function startOnline(page: Page, guest: Page) {
  await expect(page.getByTestId('mp-start-online')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('mp-start-online').click();
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await match(guest))?.online, { timeout: 20_000 }).toBe('guest');
  await page.waitForTimeout(1000);
}

test('co-op: levers, step-on lifts, areas, pickups, stations, artifact keys and map events stay in step', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const hostErrors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Co-op in step', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 }); // A: inside x 5..24, y 5..16
    sfm.createRoom(25, 4, 8, 14, { roomHeight: 32 }); // B: inside x 26..31
    sfm.createRoom(4, 20, 14, 5); // C: a closed room for the enemies, inside x 5..16, y 21..23
    sfm.placePlayerStart(6, 10, 0);
    // (A long wait to come back: the host stays dead while the guest plays on.)
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, coop: { respawnTime: 20 } } });
    const floor = sfm.floors()[0].id;
    const zA = sfm.placeThing(6, 22, 'enemy_zombie')!;
    const zB = sfm.placeThing(10, 22, 'enemy_zombie')!;
    const zC = sfm.placeThing(14, 22, 'enemy_zombie')!;
    const lever = sfm.placeThing(8, 5, 'switch', { angle: 270 })!;
    sfm.placeDoor(25, 7, { remote: true });
    sfm.linkSwitch(lever, 25, 7);
    sfm.placeDoor(25, 12, { key: 'red' });
    sfm.placeThing(16, 5, 'artifact', { props: { key: 'red', name: 'Red idol' } });
    sfm.setLift([{ x: 20, y: 8 }], { to: 8, touch: true });
    sfm.placeThing(12, 5, 'medic_station', { angle: 270 });
    const armorG = sfm.placeThing(12, 14, 'pickup_armor')!;
    const armorH = sfm.placeThing(14, 14, 'pickup_armor')!;
    const evGuestArea = sfm.story.addEvent('Guest area', { kind: 'enter', area: { floor, x: 20, y: 14, w: 2, h: 2 } }, [
      { do: 'flag', flag: 'guest_area', on: true },
    ]);
    const evHostArea = sfm.story.addEvent('Host area', { kind: 'enter', area: { floor, x: 8, y: 14, w: 2, h: 2 } }, [
      { do: 'light', level: 5 },
      { do: 'hide', thing: zA },
    ]);
    const evGuestPick = sfm.story.addEvent('Guest pickup', { kind: 'pickup', thing: armorG }, [{ do: 'flag', flag: 'g_pick', on: true }]);
    const evHostPick = sfm.story.addEvent('Host pickup', { kind: 'pickup', thing: armorH }, [{ do: 'flag', flag: 'h_pick', on: true }]);
    const orders = sfm.story.addDocument('Orders', { text: 'Hold the line.' });
    const paper = sfm.placeThing(19, 10, 'document', { props: { doc: orders } })!;
    const evGuestRead = sfm.story.addEvent('Guest read', { kind: 'read', thing: paper }, [{ do: 'flag', flag: 'g_read', on: true }]);
    const evDeadHost = sfm.story.addEvent('While the host is dead', { kind: 'enter', area: { floor, x: 21, y: 9, w: 2, h: 2 } }, [
      { do: 'flag', flag: 'dead_host_area', on: true },
      { do: 'sequence', id: sfm.story.addSequence('Briefing', [{ title: 'Briefing', text: 'Hold the line.' }]) },
    ]);
    return {
      zA,
      zB,
      zC,
      evGuestArea,
      evHostArea,
      evGuestPick,
      evHostPick,
      evGuestRead,
      evDeadHost,
      errors: sfm.problems().filter((p) => p.severity === 'error'),
    };
  });
  expect(ids.errors).toEqual([]);
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  const { ctx, guest } = await connectGuest(page, browser);
  const guestErrors = collectErrors(guest);
  await startOnline(page, guest);
  const g = (fn: () => unknown) => guest.evaluate(fn);
  const pause = (ms = 1500) => page.waitForTimeout(ms);
  const fired = async (p: Page) => (await st(p))!.story.fired;

  // 1. The guest flips the lever: it is on for the host, and shows on for the guest too.
  await g(() => {
    window.sfm.play.teleport(8.5, 5.5);
    window.sfm.play.face(270);
    window.sfm.play.use(0.1);
  });
  await pause();
  expect((await st(page))!.switches[0].on, 'host: lever on after the guest used it').toBe(true);
  expect.soft((await st(guest))!.switches[0].on, 'guest: its own lever shows on').toBe(true);

  // 2. The guest steps on a step-on lift: the host runs lifts, and sees the guest step on it.
  await g(() => {
    window.sfm.play.teleport(20.5, 8.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await pause(1200);
  const hostLift = (await st(page))!.lifts[0];
  const guestLift = (await st(guest))!.lifts[0];
  expect.soft(hostLift.pos, 'host: lift moved after the guest stepped on it').toBeGreaterThan(hostLift.low);
  expect.soft(guestLift.pos, 'guest: lift under the guest moved').toBeGreaterThan(guestLift.low);
  await g(() => window.sfm.play.teleport(17.5, 10.5));

  // 3. The guest walks into an "enter" area: the host runs the map's event.
  await g(() => {
    window.sfm.play.teleport(20.5, 14.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await pause();
  expect.soft(await fired(page), 'host: "Guest area" event fired').toContain(ids.evGuestArea);

  // 4. The guest picks up an item with a "pickup" event; then the host picks up one.
  await g(() => {
    window.sfm.play.teleport(12.5, 14.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await expect.poll(async () => (await st(guest))!.armor, { timeout: 5000 }).toBeGreaterThan(0);
  await page.evaluate(() => {
    window.sfm.play.teleport(14.5, 14.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await pause();
  const hf = await fired(page);
  expect(hf, 'host: "Host pickup" event fired').toContain(ids.evHostPick);
  expect.soft(hf, 'host: "Guest pickup" event fired').toContain(ids.evGuestPick);

  // 5. The host walks into its area: the light goes down to 5 and zombie A is hidden, on both computers.
  await page.evaluate(() => {
    window.sfm.play.teleport(8.5, 14.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await pause();
  const h5 = (await st(page))!;
  expect(h5.story.fired).toContain(ids.evHostArea);
  expect(h5.story.darkness).toBe(5);
  expect(h5.enemies.map((e) => e.id)).toEqual([ids.zB, ids.zC]);
  const g5 = (await st(guest))!;
  expect.soft(g5.story.darkness, 'guest: darkness after "light 5"').toBe(5);
  expect
    .soft(
      g5.enemies.map((e) => e.id),
      'guest: zombie A hidden too',
    )
    .toEqual([ids.zB, ids.zC]);
  // The host's zombies wake: each one is where the host has it (matched by id, not by place in the list).
  await page.evaluate(() => window.sfm.play.wakeAll());
  await pause(2000);
  const hE = (await st(page))!.enemies;
  const gE = (await st(guest))!.enemies;
  const where = (list: St['enemies'], id: string) => list.find((e) => e.id === id)!;
  for (const id of [ids.zB, ids.zC]) expect.soft(Math.abs(where(gE, id).x - where(hE, id).x), `guest: ${id} is where the host has it`).toBeLessThan(0.5);

  // 6. The guest heals at a health station: the station holds less for everyone.
  const hostCharge0 = (await st(page))!.stations[0].charge!;
  await g(() => {
    window.sfm.play.setCondition(20);
    window.sfm.play.teleport(12.5, 5.5);
    window.sfm.play.face(270);
    window.sfm.play.use(0.1);
  });
  await pause();
  const gSt = (await st(guest))!;
  const hostCharge1 = (await st(page))!.stations[0].charge!;
  expect(gSt.health, 'guest healed at the station').toBeGreaterThan(20);
  expect.soft(hostCharge1, 'host: the station holds less after the guest healed').toBeLessThan(hostCharge0);
  expect.soft(gSt.stations[0].charge, "guest: the station holds what the host's does").toBe(hostCharge1);

  // 7. The guest takes an artifact that is the red key, then opens the red door with it.
  await g(() => {
    window.sfm.play.teleport(16.5, 6.6);
    window.sfm.play.face(270);
    window.sfm.play.use(0.1);
  });
  await expect(guest.getByTestId('artifact-view')).toBeVisible({ timeout: 5000 });
  await guest.getByTestId('artifact-take').click();
  expect((await st(guest))!.keys).toContain('red');
  await g(() => {
    window.sfm.play.teleport(24.5, 12.5);
    window.sfm.play.face(0);
    window.sfm.play.use(0.1);
  });
  await pause(2000);
  const door = (await st(page))!.doors.find((d) => d.x === 25 && d.y === 12)!;
  expect.soft((await st(page))!.keys, 'host: the red key is shared').toContain('red');
  expect.soft(door.open, 'host: red door opened by the guest holding the red artifact key').toBeGreaterThan(0);

  // 8. The guest reads a document: the map's "read" event runs on the host.
  await g(() => {
    window.sfm.play.teleport(18.5, 10.5);
    window.sfm.play.face(0);
    window.sfm.play.use(0.1);
  });
  await expect(guest.getByTestId('doc-reader')).toBeVisible({ timeout: 5000 });
  await guest.getByTestId('doc-close').click();
  await expect.poll(async () => await fired(page), { timeout: 5000 }).toContain(ids.evGuestRead);

  // 9. The host dies; while it waits to come back, the guest walks into an area: the map's event still runs.
  await page.evaluate(() => window.sfm.play.damage(1000));
  expect((await st(page))!.dead).toBe(true);
  await g(() => {
    window.sfm.play.teleport(21.5, 9.5);
    window.sfm.play.simulate({}, 0.3);
  });
  await expect.poll(async () => await fired(page), { timeout: 5000 }).toContain(ids.evDeadHost);
  expect((await st(page))!.dead, 'the host was still dead when the event ran').toBe(true);
  // The event's story sequence shows for the guest too.
  await expect(guest.getByTestId('story-slide-title')).toHaveText('Briefing', { timeout: 5000 });

  expect.soft(hostErrors).toEqual([]);
  expect.soft(guestErrors).toEqual([]);
  await ctx.close();
});

/** Send one raw lobby message from the guest to the host on the reliable channel (as a changed copy of the game could). */
const raw = (guest: Page, m: unknown) =>
  guest.evaluate((m) => {
    const chans = (window as unknown as { __chans: RTCDataChannel[] }).__chans;
    const sure = chans.filter((c) => c.label === 'sure' && c.readyState === 'open').at(-1)!;
    sure.send(JSON.stringify(m));
  }, m);

test('a buggy or cheating guest cannot crash the host, poison numbers, take far items or send host-only events', async ({ page, browser }) => {
  test.setTimeout(200_000);
  const hostErrors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Cheating guest', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 });
    sfm.placePlayerStart(6, 10, 0);
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, deathmatch: { fragLimit: 0, timeLimit: 0 } } });
    for (const [x, y] of [
      [6, 6],
      [6, 15],
      [10, 6],
      [10, 15],
    ])
      sfm.placeThing(x, y, 'start_dm', { angle: 0 });
    const shotgun = sfm.placeThing(14, 7, 'weapon_shotgun')!;
    const rifle = sfm.placeThing(23, 15, 'weapon_rifle')!;
    return { shotgun, rifle };
  });
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-deathmatch').click();
  // The guest page keeps a handle on its data channels.
  const { ctx, guest } = await connectGuest(page, browser, () => {
    const list: RTCDataChannel[] = [];
    (window as unknown as { __chans: RTCDataChannel[] }).__chans = list;
    const orig = RTCPeerConnection.prototype.createDataChannel;
    RTCPeerConnection.prototype.createDataChannel = function (this: RTCPeerConnection, ...a: Parameters<typeof orig>) {
      const c = orig.apply(this, a);
      list.push(c);
      return c;
    };
  });
  await startOnline(page, guest);
  const me = (await match(guest))!.me;
  const guestOnHost = async () => (await match(page))!.fighters.find((f) => f.slot === me)!;
  const scores = async () => (await match(page))!.status!.scores.map((l) => `${l.name}: ${l.frags} kills, ${l.deaths} deaths`);

  // 1. Malformed messages: ignored, nothing thrown.
  expect(hostErrors).toEqual([]);
  await raw(guest, { t: 'st', st: null });
  await raw(guest, { t: 'ev', ev: null });
  await raw(guest, { t: 'ev', ev: { k: 'rocket' } });
  await raw(guest, { t: 'hello', name: 5 });
  await page.waitForTimeout(800);
  expect.soft(hostErrors, 'host: no exceptions from malformed messages').toEqual([]);

  // 2. A state with a text coordinate: the guest's fighter stays at a real position.
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await page.waitForTimeout(300);
  await raw(guest, { t: 'st', st: { s: me, x: 'x', y: 8, z: 0, yaw: 0, pitch: 0, w: 0, hp: 100, ar: 0, d: 0, m: 0, n: 0 } });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.sfm.play.simulate({}, 0.05));
  const pos = await guestOnHost();
  await guest.evaluate(() => window.sfm.play.holdTime(false));
  expect.soft(Number.isFinite(pos.x), `host: guest x after the bad state (got ${pos.x})`).toBe(true);

  // 3. Asking for an item from across the map: refused.
  await raw(guest, { t: 'ev', ev: { k: 'take', id: ids.rifle } });
  await page.waitForTimeout(800);
  expect.soft((await st(guest))!.owned, 'guest got the rifle from across the map').not.toContain('rifle');

  // 4. Events only the host may send, sent by the guest: ignored.
  await raw(guest, { t: 'ev', ev: { k: 'key', color: 'red' } });
  await raw(guest, { t: 'ev', ev: { k: 'give', id: ids.shotgun } });
  await raw(guest, { t: 'ev', ev: { k: 'msg', text: 'FORGED: Hosty was kicked' } });
  await page.waitForTimeout(800);
  const h4 = (await st(page))!;
  expect.soft(h4.keys, 'host: took a key from a guest message').not.toContain('red');
  expect.soft(h4.owned, 'host: took a weapon from a guest message').not.toContain('shotgun');
  // (The kill feed is only there while it has something to say.)
  const feed = page.getByTestId('kill-feed');
  expect.soft((await feed.count()) ? await feed.innerText() : '', 'host kill feed').not.toContain('FORGED');

  // 5. "I died, killed by the host" five times while alive: nothing counts.
  for (let i = 0; i < 5; i++) await raw(guest, { t: 'ev', ev: { k: 'died', by: 0, how: 'pistol' } });
  await page.waitForTimeout(800);
  expect.soft(await scores(), 'host scores after 5 forged deaths').toEqual(['Hosty: 0 kills, 0 deaths', 'Guesty: 0 kills, 0 deaths']);
  expect((await st(guest))!.dead).toBe(false);
  // A real death counts once, however often it is reported.
  await guest.evaluate(() => window.sfm.play.damage(1000));
  await expect.poll(async () => (await guestOnHost()).dead, { timeout: 5000 }).toBe(true);
  for (let i = 0; i < 3; i++) await raw(guest, { t: 'ev', ev: { k: 'died', by: 0, how: 'pistol' } });
  await page.waitForTimeout(800);
  expect.soft(await scores(), 'host scores after one real death').toEqual(['Hosty: 0 kills, 0 deaths', 'Guesty: -1 kills, 1 deaths']);

  // 6. A hit on the host with a text amount: the host's health stays a number, and it can still die.
  await raw(guest, { t: 'ev', ev: { k: 'hit', what: 'fighter', id: '0', a: 'x', how: 'pistol' } });
  await page.waitForTimeout(800);
  const h6 = (await st(page))!;
  expect.soft(Number.isFinite(h6.health), `host health after the hit (got ${h6.health})`).toBe(true);
  const h6b = await page.evaluate(() => window.sfm.play.damage(1000));
  expect.soft(h6b.dead, `host dies from 1000 damage (health ${h6b.health})`).toBe(true);

  // 7. The guest declares the match over, with its own result: ignored.
  await raw(guest, {
    t: 'ev',
    ev: {
      k: 'over',
      status: {
        mode: 'deathmatch',
        phase: 'over',
        timeLeft: null,
        wave: 0,
        waves: 0,
        enemiesLeft: 0,
        breakLeft: 0,
        teamScores: [0, 0],
        result: 'Guesty wins (forged)',
        scores: [],
      },
    },
  });
  await page.waitForTimeout(1500);
  expect.soft(await page.getByTestId('match-over').count(), 'host: match over screen from a guest message').toBe(0);
  expect.soft(hostErrors).toEqual([]);
  await ctx.close();
});

/** Send many raw lobby messages from the guest at once (a flood, all in one go). */
const rawMany = (guest: Page, list: unknown[]) =>
  guest.evaluate((list) => {
    const chans = (window as unknown as { __chans: RTCDataChannel[] }).__chans;
    const sure = chans.filter((c) => c.label === 'sure' && c.readyState === 'open').at(-1)!;
    for (const m of list) sure.send(JSON.stringify(m));
  }, list);

/** For the guest page: keep its data channels, and drop the host's snapshots while `__dropQuick` is on (a bad connection). */
function keepChannels() {
  const w = window as unknown as { __chans: RTCDataChannel[]; __dropQuick: boolean };
  w.__chans = [];
  w.__dropQuick = false;
  const orig = RTCPeerConnection.prototype.createDataChannel;
  RTCPeerConnection.prototype.createDataChannel = function (this: RTCPeerConnection, ...a: Parameters<typeof orig>) {
    const c = orig.apply(this, a);
    w.__chans.push(c);
    // First in line: a dropped message never reaches the game.
    c.addEventListener('message', (e) => {
      if (w.__dropQuick && c.label === 'quick') e.stopImmediatePropagation();
    });
    return c;
  };
}

test('a cheating guest cannot hit too hard, too fast or through walls, fire rockets it has not got, or outrun the host to an item', async ({
  page,
  browser,
}) => {
  test.setTimeout(200_000);
  const hostErrors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Cheating guest 2', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 }); // inside x 5..24, y 5..16
    sfm.createRoom(28, 4, 6, 6, { roomHeight: 32 }); // a closed room: inside x 29..32, y 5..8
    sfm.placePlayerStart(6, 10, 0);
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, deathmatch: { fragLimit: 0, timeLimit: 0 } } });
    for (const [x, y] of [
      [6, 6],
      [6, 15],
      [10, 6],
      [10, 15],
    ]) {
      sfm.placeThing(x, y, 'start_dm', { angle: 0 });
      sfm.placeThing(x + 1, y, 'weapon_rocket');
    }
    return { rifle: sfm.placeThing(23, 15, 'weapon_rifle')! };
  });
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-deathmatch').click();
  const { ctx, guest } = await connectGuest(page, browser, keepChannels);
  await startOnline(page, guest);
  const me = (await match(guest))!.me;
  const hostHp = async () => (await st(page))!.health;
  const hostAt = (x: number, y: number) =>
    page.evaluate(
      ([x, y]) => {
        window.sfm.play.teleport(x, y);
        window.sfm.play.setCondition(100, 0);
      },
      [x, y],
    );
  const hit = (a: number) => ({ t: 'ev', ev: { k: 'hit', what: 'fighter', id: '0', a, how: 'pistol' } });

  // 1. One pistol hit "for 1000": no more than a pistol shot does (the host is in plain sight).
  await hostAt(15.5, 10.5);
  await page.waitForTimeout(1500);
  await raw(guest, hit(1000));
  await page.waitForTimeout(800);
  const h1 = await hostHp();
  expect(h1, 'host: a real-sized hit still counts').toBeLessThan(100);
  expect(h1, 'host: a 1000-damage pistol hit').toBeGreaterThan(70);

  // 2. Thirty hits at once: no faster than a pistol fires.
  await hostAt(15.5, 10.5);
  await page.waitForTimeout(1500);
  await rawMany(
    guest,
    Array.from({ length: 30 }, () => hit(10)),
  );
  await page.waitForTimeout(800);
  const h2 = await st(page);
  expect(h2!.dead, 'host: killed by a burst of 30 hits').toBe(false);
  expect(h2!.health, 'host: health after a burst of 30 hits').toBeGreaterThan(20);

  // 3. The host behind walls, in the closed room: no hit lands.
  await hostAt(30.5, 6.5);
  await page.waitForTimeout(1500);
  await raw(guest, hit(10));
  await page.waitForTimeout(800);
  expect(await hostHp(), 'host: hit through the walls').toBe(100);

  // 4. Rockets: none without a weapon named, none from an unknown one, none from a launcher the guest has not got.
  const g4 = (await st(guest))!;
  const rocketFrom = (s: { x: number; y: number; z: number }, w?: string) => ({
    t: 'ev',
    ev: { k: 'rocket', x: s.x, y: s.y, z: s.z + 4, vx: 0.5, vy: 0, vz: 0, ...(w ? { w } : {}) },
  });
  await rawMany(guest, [rocketFrom(g4), rocketFrom(g4, 'nonsense'), rocketFrom(g4, 'rocket')]);
  await page.waitForTimeout(400);
  expect((await match(page))!.shots, 'host: rockets in the air from a guest without a launcher').toBe(0);

  // 5. The guest takes a launcher beside its start; then twenty of its rockets at once: no faster than it fires.
  await guest.evaluate(() => {
    const s = window.sfm.play.state()!;
    window.sfm.play.teleport(s.x + 1, s.y);
    window.sfm.play.simulate({}, 0.2);
  });
  await expect.poll(async () => (await st(guest))!.owned, { timeout: 5000 }).toContain('rocket');
  await page.waitForTimeout(500);
  const g5 = (await st(guest))!;
  await rawMany(
    guest,
    Array.from({ length: 20 }, () => rocketFrom(g5, 'rocket')),
  );
  await page.waitForTimeout(400);
  const shots = (await match(page))!.shots;
  expect(shots, 'host: the guest can fire the launcher it took').toBeGreaterThanOrEqual(1);
  expect(shots, 'host: rockets from a burst of 20').toBeLessThanOrEqual(3);

  // 6. One forged state beside the far rifle, then "take": the host does not believe the guest got there.
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await page.waitForTimeout(300);
  await raw(guest, { t: 'st', st: { s: me, x: 23.5, y: 15.5, z: g5.z, yaw: 0, pitch: 0, w: 1, hp: 100, ar: 0, d: 0, m: 0, n: 0 } });
  await raw(guest, { t: 'ev', ev: { k: 'take', id: ids.rifle } });
  await page.waitForTimeout(1500);
  expect(
    (await st(page))!.pickups.some((p) => p.type === 'weapon_rifle' && !p.taken),
    'host: the far rifle is still there',
  ).toBe(true);
  expect((await st(guest))!.owned, 'guest: got the far rifle').not.toContain('rifle');
  await guest.evaluate(() => window.sfm.play.holdTime(false));
  expect.soft(hostErrors).toEqual([]);
  await ctx.close();
});

test('the guest keeps up: doors after lost snapshots, gliding players, and no pile of effects while it stands still', async ({ page, browser }) => {
  test.setTimeout(200_000);
  const hostErrors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Keeping up', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 }); // A: inside x 5..24, y 5..16
    sfm.createRoom(25, 4, 8, 14, { roomHeight: 32 }); // B: inside x 26..31
    sfm.placeDoor(25, 10);
    sfm.placePlayerStart(6, 10, 0);
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  const { ctx, guest } = await connectGuest(page, browser, keepChannels);
  const guestErrors = collectErrors(guest);
  await startOnline(page, guest);
  const door = async (p: Page) => (await st(p))!.doors.find((d) => d.x === 25 && d.y === 10)!.open;

  // 1. The host opens a door while the guest's connection drops the snapshots: once they come again, the door is open there too.
  await guest.evaluate(() => ((window as unknown as { __dropQuick: boolean }).__dropQuick = true));
  await page.evaluate(() => {
    window.sfm.play.teleport(24.5, 10.5);
    window.sfm.play.face(0);
    window.sfm.play.use(0.1);
  });
  await expect.poll(async () => await door(page), { timeout: 5000 }).toBe(1);
  await page.waitForTimeout(1000);
  expect(await door(guest), 'guest: no snapshots, so the door still looks shut').toBe(0);
  await guest.evaluate(() => ((window as unknown as { __dropQuick: boolean }).__dropQuick = false));
  await expect.poll(async () => await door(guest), { timeout: 2500, intervals: [100] }).toBe(1);

  // 2. The guest walks: on the host its player glides between updates (more places than updates) and its legs move.
  await guest.evaluate(() => {
    window.sfm.play.teleport(8.5, 7.5);
    window.sfm.play.face(0);
  });
  await page.waitForTimeout(1000);
  const sampling = page.evaluate(
    (slot) =>
      new Promise<{ xs: number; walk: number }>((done) => {
        const xs = new Set<number>();
        let walk = 0;
        const end = performance.now() + 2000;
        const look = () => {
          const f = window.sfm.play.match()!.fighters.find((x) => x.slot === slot)!;
          xs.add(Math.round(f.x * 1000));
          walk = Math.max(walk, f.walk);
          if (performance.now() < end) requestAnimationFrame(look);
          else done({ xs: xs.size, walk });
        };
        look();
      }),
    (await match(guest))!.me,
  );
  let updates = 0;
  for (let i = 0; i < 12; i++) {
    await guest.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 0.1));
    updates += 2;
    await guest.waitForTimeout(120);
  }
  const seen = await sampling;
  expect(seen.walk, 'host: the guest player walks (its legs move)').toBeGreaterThan(0);
  expect(seen.xs, `host: places seen for the guest player while it walked (${updates} updates)`).toBeGreaterThan(updates + 5);

  // 3. The guest stands still (its game held) while the host fires and fires at a wall: the guest keeps a few hundred effects at most.
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await page.evaluate(() => {
    window.sfm.play.teleport(20.5, 10.5);
    window.sfm.play.face(90);
    window.sfm.play.give('minigun');
    window.sfm.play.slot(5);
  });
  for (let i = 0; i < 12; i++) {
    await page.evaluate(() => {
      window.sfm.play.setReserve('bullets', 400);
      for (let k = 0; k < 6; k++) window.sfm.play.fire(0.5);
    });
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(500);
  const fx = (await match(guest))!.effects;
  expect(fx, 'guest: effects kept while it stood still').toBeLessThanOrEqual(300);
  expect(fx, 'guest: effects from the host arrived').toBeGreaterThan(20);
  await guest.evaluate(() => window.sfm.play.holdTime(false));
  expect.soft(hostErrors).toEqual([]);
  expect.soft(guestErrors).toEqual([]);
  await ctx.close();
});

test('horde: bodies and drops do not pile up, and a bot that comes back is hurt by a hurting floor', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const tele = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Horde tidy', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 }); // inside x 5..24, y 5..16
    sfm.placePlayerStart(6, 10, 0);
    // Lava everywhere but a small safe corner for the player.
    const cells: { x: number; y: number }[] = [];
    for (let x = 5; x <= 24; x++) for (let y = 5; y <= 16; y++) if (!(x <= 7 && y >= 9 && y <= 11)) cells.push({ x, y });
    sfm.setHazard(cells, 'lava');
    sfm.placeTeleporter(6, 11, 15, 10);
    // A teleporter (or where it lands) on the exit would replace it: refused, and the exit stays.
    const exit = sfm.placeThing(24, 16, 'exit')!;
    const onExit = sfm.placeTeleporter(22, 16, 24, 16);
    const why = sfm.lastError()?.code;
    const exitStays = sfm.things().some((t) => t.id === exit);
    for (const [x, y] of [
      [20, 6],
      [20, 15],
      [15, 6],
    ])
      sfm.placeThing(x, y, 'horde_spawn');
    sfm.setGameSettings({
      multiplayer: { enabled: true, internet: false, horde: { waves: 20, firstWave: 6, breakTime: 3, bossEvery: 0 } },
    });
    return { onExit, why, exitStays };
  });
  expect(tele).toEqual({ onExit: null, why: 'exit_in_the_way', exitStays: true });
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-multiplayer').click();
  await page.getByTestId('mp-name').fill('Tester');
  await page.getByTestId('mp-bots-menu').click();
  await page.getByTestId('mp-mode-horde').click();
  await page.getByTestId('mp-bots').fill('1');
  await page.getByTestId('mp-start-bots').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));

  // Kill every enemy standing (each one put where the teleporter lands, then the player steps on the pad), for a few waves.
  const killAll = () =>
    page.evaluate(() => {
      const p = window.sfm.play;
      for (const e of p.state()!.enemies) {
        if (e.mode === 'dead') continue;
        p.moveEnemy(e.id, 15.5, 10.5);
        p.teleport(6.5, 9.5);
        p.simulate({}, 0.05);
        p.teleport(6.5, 11.5);
        p.simulate({}, 0.05);
      }
      p.teleport(6.5, 9.5);
      p.setCondition(100, 100);
    });
  let botBack = false;
  let takenMost = 0;
  let firstDrops: string[] = [];
  let botHurtAfterComingBack = false;
  let botDied = false;
  for (let i = 0; i < 60 && !(botHurtAfterComingBack && (await page.evaluate(() => window.sfm.play.match()!.status!.wave)) >= 6); i++) {
    await killAll();
    const { m, lying, taken } = await page.evaluate(() => {
      const p = window.sfm.play;
      p.simulate({}, 1);
      p.setCondition(100, 100);
      // (Drops told apart by kind and place.)
      const pk = p.state()!.pickups;
      return {
        m: p.match()!,
        lying: pk.filter((x) => !x.taken).map((x) => `${x.type}@${x.x.toFixed(2)},${x.y.toFixed(2)}`),
        taken: pk.filter((x) => x.taken).length,
      };
    });
    takenMost = Math.max(takenMost, taken);
    if (!firstDrops.length) firstDrops = lying;
    const bot = m.fighters.find((f) => f.kind === 'bot')!;
    if (bot.dead) botDied = true;
    else if (botDied && !botBack) botBack = true;
    else if (botBack && bot.health < 100) botHurtAfterComingBack = true;
  }
  const m = await page.evaluate(() => {
    window.sfm.play.simulate({}, 5);
    return window.sfm.play.match()!;
  });
  expect(m.status!.wave, 'waves beaten').toBeGreaterThanOrEqual(6);
  expect(m.bodies, 'bodies left lying after many waves').toBeLessThanOrEqual(24);
  expect(botDied, 'the bot died on the lava').toBe(true);
  expect(botHurtAfterComingBack, 'the bot that came back is hurt by the lava').toBe(true);

  // Drops: the ones taken go from the list at once; the ones nobody takes go after a while (new ones keep coming).
  expect(takenMost, 'taken drops still in the list').toBe(0);
  expect(firstDrops.length, 'drops seen lying about').toBeGreaterThan(0);
  const still = await page.evaluate((firstDrops) => {
    for (let i = 0; i < 70; i++) {
      window.sfm.play.simulate({}, 1);
      window.sfm.play.setCondition(100, 100);
    }
    const now = new Set(
      window.sfm.play
        .state()!
        .pickups.filter((x) => !x.taken)
        .map((x) => `${x.type}@${x.x.toFixed(2)},${x.y.toFixed(2)}`),
    );
    return firstDrops.filter((k) => now.has(k)).length;
  }, firstDrops);
  expect(still, 'the first drops nobody took, 70 s later').toBe(0);
  expect(errors).toEqual([]);
});

test('the menu: cancelling a join frees it, and leaving it closes the invite and the join', async ({ page }) => {
  test.setTimeout(90_000);
  // Count every connection the page makes.
  await page.addInitScript(() => {
    const Orig = window.RTCPeerConnection;
    const list: RTCPeerConnection[] = [];
    (window as unknown as { __pcs: RTCPeerConnection[] }).__pcs = list;
    window.RTCPeerConnection = class extends Orig {
      constructor(...a: ConstructorParameters<typeof RTCPeerConnection>) {
        super(...a);
        list.push(this);
      }
    } as typeof RTCPeerConnection;
  });
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('MP menu', 'empty');
    sfm.createRoom(4, 4, 12, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  const openMenu = async () => {
    expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
    await page.getByTestId('title-multiplayer').click();
    await expect(page.getByTestId('mp-screen')).toBeVisible();
  };
  const pcStates = () => page.evaluate(() => (window as unknown as { __pcs: RTCPeerConnection[] }).__pcs.map((pc) => pc.signalingState));
  await openMenu();

  // An invite waiting for a reply is closed when the menu goes.
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-invite').click();
  const invite = await page.getByTestId('mp-invite-code').inputValue({ timeout: 15_000 });
  expect(invite).toMatch(/^SFM1-I-/);
  expect(await pcStates()).toEqual(['have-local-offer']);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('mp-screen')).toHaveCount(0);
  expect.soft(await pcStates(), 'invite connection after the menu closed').toEqual(['closed']);

  // Join, then Cancel while waiting for the host: the menu is free again.
  await openMenu();
  await page.getByTestId('mp-join-menu').click();
  await page.getByTestId('mp-invite-input').fill(invite);
  await page.getByTestId('mp-make-reply').click();
  await expect(page.getByTestId('mp-reply-code')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('mp-host-menu')).toBeVisible();
  expect((await pcStates()).at(-1)).toBe('closed');
  expect.soft(await page.getByTestId('mp-host-menu').isEnabled(), 'Host an online game enabled after Cancel').toBe(true);
  await page.getByTestId('mp-join-menu').click();
  await page.getByTestId('mp-invite-input').fill(invite);
  await expect(page.getByTestId('mp-make-reply')).toBeEnabled();
  await expect(page.getByTestId('mp-make-reply')).toContainText('Make my reply code');
  await expect(page.getByTestId('mp-error')).toHaveCount(0);
  await page.getByTestId('mp-back').click();

  // A join waiting for the host is closed when the menu goes.
  await page.evaluate(() => window.sfm.play.stop());
  await openMenu();
  const before = (await pcStates()).length;
  await page.getByTestId('mp-join-menu').click();
  await page.getByTestId('mp-invite-input').fill(invite);
  await page.getByTestId('mp-make-reply').click();
  await expect(page.getByTestId('mp-reply-code')).toBeVisible({ timeout: 15_000 });
  expect((await pcStates()).length).toBe(before + 1);
  await page.evaluate(() => window.sfm.play.stop());
  expect.soft((await pcStates()).at(-1), 'joining connection after the menu closed').toBe('closed');
});
