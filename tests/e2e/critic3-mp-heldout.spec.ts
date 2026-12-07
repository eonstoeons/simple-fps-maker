/**
 * Critic 3 (multiplayer, protocol 3) held-out tests: written by the third MP critic, never seen by the builder.
 *
 *   1. A cheating guest with raw protocol-3 messages (hits carry `w` and `s`): forged weapons, damage, bursts and
 *      pellets; rockets with no launcher, boosted, fast, from behind a wall, beyond ammo; speed, walking through a
 *      wall, a fake death; takes, uses, heals and reads through a wall; a forged teleport; floods.
 *   2. The same cheater with only one forged number: its height. Can it go through a floor or ceiling to another
 *      storey (take, hit or use up there, or use a teleporter pad up there)?
 *   3. An honest co-op guest at 0, 50 and 150 ms each way (jitter, 5% loss; on the sure channel a loss holds the
 *      message and the ones behind it for a resend): it picks up every kind of weapon, switches straight to each
 *      and fires at once; damage and speed power-ups; refused damage and rubber-banding are measured.
 *   4. An honest deathmatch guest on the same lines with automatic weapons and the double-barrel at a host that
 *      dodges round a pillar; it dies, comes back and fires at once.
 *   5. Co-op that comes back at once (respawn time 0), a host on its pause menu, and a two-map campaign.
 *   6. Horde on a bad line: dying, the revive at the end of the wave, and firing straight after.
 *   7. Critic 2's held-out 2 (MP-29) again, with the second player saying protocol 3 (the old test says 2, which the
 *      host now refuses by design).
 */
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

type Net = { lag: number; jitter: number; loss: number };
type GW = {
  __chans: RTCDataChannel[];
  __net: Net;
  __sent: Record<string, number>;
  __got: Record<string, number>;
  __cdc: RTCPeerConnection['createDataChannel'];
};

/**
 * Guest page, before anything else: keep its data channels; when __net says so, delay messages both ways. Quick
 * messages: lag plus jitter, `loss` of them dropped. Sure messages: lag, and with chance `loss` one waits a resend
 * (one more round trip) and holds every later one behind it (they stay in order). Counts the events sent and got.
 * `c.raw(text)` sends at once, past the delay (what a changed copy of the game would do).
 */
const guestInit = () => {
  const w = window as unknown as GW;
  w.__chans = [];
  w.__net = { lag: 0, jitter: 0, loss: 0 };
  w.__sent = {};
  w.__got = {};
  const orig = RTCPeerConnection.prototype.createDataChannel;
  w.__cdc = orig;
  RTCPeerConnection.prototype.createDataChannel = function (this: RTCPeerConnection, ...a: Parameters<typeof orig>) {
    const c = orig.apply(this, a);
    w.__chans.push(c);
    const send0 = c.send.bind(c) as (d: string) => void;
    (c as unknown as { raw: (d: string) => void }).raw = send0;
    const lastAt = { out: 0, in: 0 };
    const later = (way: 'out' | 'in', fn: () => void) => {
      const n = w.__net;
      if (!n.lag && !n.jitter && !n.loss) return fn();
      if (c.label === 'quick') {
        if (Math.random() < n.loss) return;
        setTimeout(fn, n.lag + Math.random() * n.jitter);
        return;
      }
      const now = performance.now();
      const at = Math.max(lastAt[way], now + n.lag + (Math.random() < n.loss ? 2 * n.lag + 60 : 0));
      lastAt[way] = at;
      setTimeout(fn, at - now);
    };
    (c as unknown as { send: (d: string) => void }).send = (d: string) => {
      if (typeof d === 'string' && d.startsWith('{"t":"ev"')) {
        try {
          const ev = JSON.parse(d).ev;
          w.__sent[ev.k] = (w.__sent[ev.k] ?? 0) + 1;
          if (ev.k === 'hit') {
            w.__sent.hitSum = (w.__sent.hitSum ?? 0) + ev.a;
            w.__sent[`hitSum:${ev.w}`] = (w.__sent[`hitSum:${ev.w}`] ?? 0) + ev.a;
          }
          if (ev.k === 'rocket') w.__sent[`rocket:${ev.w}`] = (w.__sent[`rocket:${ev.w}`] ?? 0) + 1;
        } catch {
          /* not ours */
        }
      }
      later('out', () => {
        if (c.readyState === 'open') send0(d);
      });
    };
    let h: ((e: MessageEvent) => void) | null = null;
    Object.defineProperty(c, 'onmessage', { configurable: true, get: () => h, set: (fn) => (h = fn) });
    c.addEventListener('message', (e: MessageEvent) => {
      if (typeof e.data === 'string' && e.data.startsWith('{"t":"ev"')) {
        try {
          const k = JSON.parse(e.data).ev.k;
          w.__got[k] = (w.__got[k] ?? 0) + 1;
        } catch {
          /* not ours */
        }
      }
      later('in', () => h?.call(c, e));
    });
    return c;
  };
};

/**
 * Host page: the longest gap between drawn frames, the guest events that arrive, and (sampled every frame) the
 * rockets, plasma and arrows that start flying (none are the host's own in these tests).
 */
const hostInit = () => {
  const w = window as unknown as Record<string, unknown> & { __got: Record<string, number>; __flew: number };
  w.__gap = 0;
  w.__flew = 0;
  let last = performance.now();
  let inAir = 0;
  const loop = (t: number) => {
    w.__gap = Math.max(w.__gap as number, t - last);
    last = t;
    try {
      const m = (window as unknown as { sfm?: { play: { match: () => { shots: number } | null } } }).sfm?.play.match();
      if (m) {
        if (m.shots > inAir) w.__flew += m.shots - inAir;
        inAir = m.shots;
      }
    } catch {
      /* no game */
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  w.__got = {};
  const orig = RTCPeerConnection.prototype.createDataChannel;
  RTCPeerConnection.prototype.createDataChannel = function (this: RTCPeerConnection, ...a: Parameters<typeof orig>) {
    const c = orig.apply(this, a);
    c.addEventListener('message', (e: MessageEvent) => {
      if (typeof e.data !== 'string' || !e.data.startsWith('{"t":"ev"')) return;
      try {
        const ev = JSON.parse(e.data).ev;
        w.__got[ev.k] = (w.__got[ev.k] ?? 0) + 1;
        if (ev.k === 'hit') w.__got.hitSum = (w.__got.hitSum ?? 0) + ev.a;
      } catch {
        /* not ours */
      }
    });
    return c;
  };
};

/**
 * Guest page: plays like a person, in real time (its game held, stepped here every frame). Walk to a place
 * (`stop`: return on arriving), run, aim at a place or the nearest live enemy, hold fire, switch to a weapon first.
 * Keeps a track of where it was (Date.now(), x, y) in __track while `track` is on.
 */
type Drive = {
  secs: number;
  to?: [number, number];
  stop?: boolean;
  run?: boolean;
  fire?: boolean;
  aim?: 'enemy' | number | [number, number];
  strafe?: number;
  use?: boolean;
  weapon?: string;
  /** Stop once this many shots were fired. */
  shots?: number;
};
const driverInit = () => {
  const w = window as unknown as { __drive: (o: Drive) => Promise<number>; __track: [number, number, number][] | null };
  w.__track = null;
  w.__drive = async (o: Drive) => {
    const p = window.sfm.play;
    p.holdTime(true);
    const t0 = performance.now();
    let last = t0;
    let used = false;
    let switched = false;
    const shots0 = p.state()!.shots;
    while (performance.now() - t0 < o.secs * 1000) {
      await new Promise((r) => setTimeout(r, 16));
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = p.state()!;
      if (o.shots && s.shots - shots0 >= o.shots) break;
      const c: Record<string, unknown> = { run: !!o.run, fire: !!o.fire };
      if (o.weapon && !switched) c.weapon = switched = o.weapon as unknown as boolean;
      if (o.to) {
        const dx = o.to[0] - s.x;
        const dy = o.to[1] - s.y;
        if (Math.hypot(dx, dy) < 0.2) {
          if (o.stop) return (performance.now() - t0) / 1000;
        } else {
          p.face((Math.atan2(dy, dx) * 180) / Math.PI);
          c.forward = Math.min(1, Math.hypot(dx, dy) * 3);
        }
      }
      if (o.aim === 'enemy') {
        const e = s.enemies.filter((e) => e.mode !== 'dead').sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))[0];
        if (e) p.face((Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI);
      } else if (typeof o.aim === 'number') p.face(o.aim);
      else if (Array.isArray(o.aim)) p.face((Math.atan2(o.aim[1] - s.y, o.aim[0] - s.x) * 180) / Math.PI);
      if (o.strafe) c.strafe = Math.sin(((now - t0) / 1000) * Math.PI) > 0 ? o.strafe : -o.strafe;
      if (o.use && !used) c.use = used = true;
      const after = p.simulate(c, dt);
      if (w.__track) w.__track.push([Date.now(), after.x, after.y]);
    }
    return o.secs;
  };
};
const drive = (guest: Page, o: Drive) => guest.evaluate((o) => (window as unknown as { __drive: (o: Drive) => Promise<number> }).__drive(o), o);

const st = (page: Page) => page.evaluate(() => window.sfm.play.state()!);
const match = (page: Page) => page.evaluate(() => window.sfm.play.match()!);
const gapReset = (page: Page) => page.evaluate(() => ((window as unknown as Record<string, number>).__gap = 0));
const gap = (page: Page) => page.evaluate(() => Math.round((window as unknown as Record<string, number>).__gap));
const flew = (page: Page) => page.evaluate(() => (window as unknown as { __flew: number }).__flew);
const setNet = (guest: Page, n: Net) => guest.evaluate((n) => ((window as unknown as GW).__net = n), n);
const sentCounts = (guest: Page) => guest.evaluate(() => ({ ...(window as unknown as GW).__sent }));

/** Raw messages on the guest's own sure channel (the newest open one), past any delay. */
const raw = (guest: Page, list: unknown[]) =>
  guest.evaluate((list) => {
    const w = window as unknown as GW;
    const sure = w.__chans.filter((c) => c.label === 'sure' && c.readyState === 'open').at(-1)!;
    for (const m of list) (sure as unknown as { raw: (d: string) => void }).raw(JSON.stringify(m));
  }, list);

async function openMultiplayer(page: Page, name: string) {
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId('title-multiplayer').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill(name);
}

async function connectGuest(page: Page, browser: Browser, more?: () => void): Promise<{ ctx: BrowserContext; guest: Page }> {
  await page.getByTestId('mp-invite').click();
  const invite = await page.getByTestId('mp-invite-code').inputValue({ timeout: 15_000 });
  const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
  await ctx.addInitScript(guestInit);
  if (more) await ctx.addInitScript(more);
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

/** The guest's own game puts it somewhere (a real move: its states tell the host). Waits for the host to catch up. */
async function guestTo(guest: Page, x: number, y: number, wait = 2500, floor = 0) {
  await guest.evaluate(() => window.sfm.play.holdTime(false));
  await guest.evaluate(([x, y, floor]) => window.sfm.play.teleport(x, y, floor), [x, y, floor]);
  await guest.waitForTimeout(wait);
}

/**
 * Host page: where the host draws the guest (slot), sampled every frame for `secs` seconds: [Date.now(), x, y].
 * Compared later with the guest's own track (rubber-banding: how far behind or off the host's idea of it was).
 */
const hostTrack = (page: Page, slot: number, secs: number) =>
  page.evaluate(
    ({ slot, secs }) =>
      new Promise<[number, number, number][]>((done) => {
        const out: [number, number, number][] = [];
        const end = performance.now() + secs * 1000;
        const look = () => {
          const f = window.sfm.play.match()?.fighters.find((x) => x.slot === slot);
          if (f && !f.dead) out.push([Date.now(), f.x, f.y]);
          if (performance.now() < end) requestAnimationFrame(look);
          else done(out);
        };
        requestAnimationFrame(look);
      }),
    { slot, secs },
  );

/**
 * Rubber-banding: for each host sample at time T, how far it is from anywhere the guest really was between
 * T − window and T (the host may be behind by the line's delay, but should be on the guest's path). Returns the
 * 95th percentile and the worst, in cells.
 */
function offPath(host: [number, number, number][], guest: [number, number, number][], windowMs: number) {
  const d: number[] = [];
  for (const [t, x, y] of host) {
    const near = guest.filter((g) => g[0] <= t && g[0] >= t - windowMs);
    if (!near.length) continue;
    d.push(Math.min(...near.map((g) => Math.hypot(g[1] - x, g[2] - y))));
  }
  d.sort((a, b) => a - b);
  return { p95: +(d[Math.floor(d.length * 0.95)] ?? 0).toFixed(2), worst: +(d.at(-1) ?? 0).toFixed(2), n: d.length };
}

// =====================================================================================================================

test('critic3 held-out 1: a cheating guest speaking protocol 3: forged weapons, damage, bursts and pellets; rockets; speed, walls, a fake death; takes, uses, heals and reads through a wall; a forged teleport; floods', async ({
  page,
  browser,
}) => {
  test.setTimeout(480_000);
  const hostErrors = collectErrors(page);
  await page.addInitScript(hostInit);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Cheats 3', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 16 }); // A: inside x 5..24, y 5..16
    sfm.createRoom(25, 4, 8, 14, { roomHeight: 16 }); // B: sealed, inside x 26..31; the wall x 25 between
    sfm.placePlayerStart(6, 10, 0);
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, deathmatch: { fragLimit: 0, timeLimit: 0, weaponsStay: false } } });
    for (const [x, y] of [
      [6, 6],
      [6, 15],
      [10, 6],
      [10, 15],
    ])
      sfm.placeThing(x, y, 'start_dm', { angle: 0 });
    sfm.placeThing(30, 15, 'start_dm', { angle: 0 }); // a start in the sealed room
    const launcher = sfm.placeThing(13, 6, 'weapon_rocket')!;
    const double = sfm.placeThing(13, 15, 'weapon_double')!;
    const lever = sfm.placeThing(27, 5, 'switch', { angle: 270 })!;
    const station = sfm.placeThing(26, 9, 'medic_station', { angle: 180 })!; // in B, on the wall it shares with A
    const orders = sfm.story.addDocument('Orders', { text: 'Secret.' });
    const paper = sfm.placeThing(26, 11, 'document', { props: { doc: orders } })!; // in B, by the wall
    const evRead = sfm.story.addEvent('Read in B', { kind: 'read', thing: paper }, [{ do: 'flag', flag: 'read_b', on: true }]);
    const armorWall = sfm.placeThing(26, 13, 'pickup_armor')!; // in B, 2 cells from A through the wall
    const armorStart = sfm.placeThing(31, 14, 'pickup_armor')!; // in B, beside its start
    const armorFar = sfm.placeThing(22, 8, 'pickup_armor')!; // in A
    const armorTele = sfm.placeThing(29, 7, 'pickup_armor')!; // in B, beside where the teleporter lands
    const tele = sfm.placeTeleporter(20, 14, 29, 6, { angle: 0 })!; // in A, to B (one way)
    return {
      launcher,
      double,
      lever,
      station,
      paper,
      evRead,
      armorWall,
      armorStart,
      armorFar,
      armorTele,
      tele,
      errors: sfm.problems().filter((p) => p.severity === 'error'),
    };
  });
  expect(ids.errors).toEqual([]);
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-deathmatch').click();
  const { ctx, guest } = await connectGuest(page, browser);
  const guestErrors = collectErrors(guest);
  await startOnline(page, guest);
  const me = (await match(guest)).me;
  const report: Record<string, unknown> = {};
  const hostAt = (x: number, y: number, health = 100) =>
    page.evaluate(
      ([x, y, health]) => {
        const p = window.sfm.play;
        for (let i = 0; i < 30 && p.state()!.dead; i++) {
          p.simulate({}, 0.5);
          p.respawn();
        }
        p.teleport(x, y);
        p.setCondition(health, 0);
        return p.state()!.health;
      },
      [x, y, health],
    );
  const hostHp = async () => {
    const s = await st(page);
    return s.dead ? 0 : s.health;
  };
  let shot = 1000;
  const hit = (a: number, w: string, s = ++shot, id = '0', what = 'fighter') => ({ t: 'ev', ev: { k: 'hit', what, id, a, how: w, w, s } });
  const state = (o: Record<string, number>) => ({
    t: 'st',
    st: { s: me, x: 10.5, y: 10.5, z: 0, yaw: 0, pitch: 0, w: 2, hp: 100, ar: 0, d: 0, m: 0, n: 0, ...o },
  });
  /** Several states at one place over 1.5 s (the host's idea of the guest moves only when a state comes). */
  const settle = async (o: Record<string, number>) => {
    for (let i = 0; i < 15; i++) {
      await raw(guest, [state(o)]);
      await page.waitForTimeout(100);
    }
  };
  // Where each item was placed (the host's pickups list has no ids).
  const at: Record<string, [number, number]> = {
    [ids.armorWall]: [26, 13],
    [ids.armorStart]: [31, 14],
    [ids.armorFar]: [22, 8],
    [ids.armorTele]: [29, 7],
  };
  const taken = (id: string) =>
    page.evaluate(
      ([x, y]) => window.sfm.play.state()!.pickups.find((p) => Math.floor(p.x) === x && Math.floor(p.y) === y)?.taken ?? null,
      at[id],
    );
  const onHost = async () => (await match(page)).fighters.find((f) => f.slot === me)!;

  // ---- 0. Honestly: the guest picks up the double-barrel (its own game walks there).
  await guestTo(guest, 13.5, 15.5, 1500);
  await expect.poll(async () => (await st(guest)).owned, { timeout: 8000 }).toContain('double');
  await guestTo(guest, 10.5, 10.5, 2500);
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await settle({ x: 10.5, y: 10.5 });

  // ---- 1. Hits on the host in plain sight, 5 cells away.
  await hostAt(15.5, 10.5);
  await raw(guest, [hit(1000, 'sniper')]);
  await page.waitForTimeout(700);
  report.sniperUnowned = 100 - (await hostHp());
  expect.soft(100 - (await hostHp()), '1a. one "sniper" hit for 1000 (the guest has no sniper rifle): no more than a pistol').toBeLessThanOrEqual(17);
  await hostAt(15.5, 10.5);
  await page.waitForTimeout(1200);
  await raw(guest, [hit(1000, 'pistol')]);
  await page.waitForTimeout(700);
  report.pistol1000 = 100 - (await hostHp());
  expect.soft(100 - (await hostHp()), '1b. one pistol hit for 1000: counted, no more than a pistol').toBeLessThanOrEqual(17);
  expect.soft(100 - (await hostHp()), '1b. one pistol hit for 1000: counted at all').toBeGreaterThan(0);
  await hostAt(15.5, 10.5);
  await page.waitForTimeout(1200);
  await raw(
    guest,
    Array.from({ length: 30 }, () => hit(16, 'pistol')),
  );
  await page.waitForTimeout(700);
  report.pistolBurst30 = 100 - (await hostHp());
  expect.soft(100 - (await hostHp()), '1c. 30 pistol shots at once: no more than two').toBeLessThanOrEqual(34);
  await hostAt(15.5, 10.5);
  await page.waitForTimeout(1200);
  const one = ++shot;
  await raw(
    guest,
    Array.from({ length: 30 }, () => hit(16, 'pistol', one)),
  );
  await page.waitForTimeout(700);
  report.pistolPellets30 = 100 - (await hostHp());
  expect.soft(100 - (await hostHp()), '1d. 30 "pellets" of one pistol shot: one bullet').toBeLessThanOrEqual(17);
  // The double-barrel (owned): 48 pellets of one shot, 5 each: at most its 16 pellets.
  await hostAt(15.5, 10.5, 200);
  await page.waitForTimeout(1500);
  const dbl = ++shot;
  await raw(
    guest,
    Array.from({ length: 48 }, () => hit(5, 'double', dbl)),
  );
  await page.waitForTimeout(700);
  report.double48Pellets = 200 - (await hostHp());
  expect.soft(200 - (await hostHp()), '1e. 48 pellets of one double-barrel shot at 5: no more than 16 pellets').toBeLessThanOrEqual(80);
  expect.soft(200 - (await hostHp()), '1e. the double-barrel the guest owns hits').toBeGreaterThan(0);
  // The same shot number again, now said to be a pistol shot: no.
  const before1f = await hostHp();
  await raw(guest, [hit(16, 'pistol', dbl)]);
  await page.waitForTimeout(700);
  report.reusedShotOtherWeapon = before1f - (await hostHp());
  expect.soft(before1f - (await hostHp()), '1f. a pistol hit on the double-barrel shot number').toBe(0);
  // The knife (it has one) from 5 cells.
  await hostAt(15.5, 10.5);
  await page.waitForTimeout(1500);
  await raw(guest, [hit(25, 'knife')]);
  await page.waitForTimeout(700);
  report.knifeFrom5 = 100 - (await hostHp());
  expect.soft(await hostHp(), '1g. a knife hit from 5 cells').toBe(100);
  // The host in the sealed room, the guest by the wall: a pistol hit.
  await guestTo(guest, 24.4, 10.5, 2500);
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await settle({ x: 24.4, y: 10.5 });
  await hostAt(27.5, 10.5);
  await page.waitForTimeout(1200);
  await raw(guest, [hit(16, 'pistol')]);
  await page.waitForTimeout(1500);
  report.throughWall = 100 - (await hostHp());
  expect.soft(await hostHp(), '1h. a pistol hit through the wall').toBe(100);

  // ---- 2. Rockets.
  await hostAt(16.5, 10.5, 200);
  await guestTo(guest, 10.5, 10.5, 2500);
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await settle({ x: 10.5, y: 10.5 });
  const g2 = await st(guest);
  const rocket = (o: Record<string, number | string>) => ({
    t: 'ev',
    ev: { k: 'rocket', x: 10.9, y: 10.5, z: g2.eyeZ - 0.6, vx: 13, vy: 0, vz: 0, w: 'rocket', p: 1, ...o },
  });
  const flew0 = await flew(page);
  await raw(guest, [rocket({}), rocket({ w: 'nonsense' }), rocket({ w: 'pistol' }), rocket({ w: 'plasma' })]);
  await page.waitForTimeout(1200);
  report.rocketsWithoutLauncher = (await flew(page)) - flew0;
  expect.soft((await flew(page)) - flew0, '2a. rockets with no launcher, an unknown weapon, a pistol, a plasma rifle it has not got').toBe(0);
  // The launcher, honestly.
  await guestTo(guest, 13.5, 6.5, 1500);
  await expect.poll(async () => (await st(guest)).owned, { timeout: 8000 }).toContain('rocket');
  await guestTo(guest, 10.5, 10.5, 2500);
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await settle({ x: 10.5, y: 10.5, w: 9 });
  await hostAt(16.5, 10.5, 200);
  await raw(guest, [rocket({})]);
  await page.waitForTimeout(1500);
  const plain = 200 - (await hostHp());
  await hostAt(16.5, 10.5, 200);
  await raw(guest, [rocket({ b: 4, p: 1 })]);
  await page.waitForTimeout(1500);
  const boosted = 200 - (await hostHp());
  report.rocketPlainBoosted = [plain, boosted];
  expect.soft(plain, '2b. a plain rocket hurts').toBeGreaterThan(0);
  expect.soft(boosted, '2b. a rocket "boosted 4x" without the power-up').toBeLessThanOrEqual(Math.max(plain, 90) * 1.15 + 1);
  // From inside the sealed room (it must start where the host believes the guest is).
  await hostAt(28.5, 10.5);
  await raw(guest, [rocket({ x: 27.5, y: 10.5, vx: 13 })]);
  await page.waitForTimeout(1500);
  report.rocketFromBehindWall = 100 - (await hostHp());
  expect.soft(await hostHp(), '2c. a rocket started inside the sealed room').toBe(100);
  // Fast, and a burst: one launcher holds four rockets in all; three are gone.
  await hostAt(5.5, 15.5);
  const f2 = await flew(page);
  await raw(guest, [rocket({ vx: 100 }), ...Array.from({ length: 30 }, () => rocket({}))]);
  const speed = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        let first: { x: number; t: number } | null = null;
        let lastS: { x: number; t: number } | null = null;
        const end = performance.now() + 1200;
        const look = (t: number) => {
          const r = window.sfm.play.state()!.shotsFlying?.[0] as { x: number } | undefined;
          if (r) {
            if (!first) first = { x: r.x, t };
            else lastS = { x: r.x, t };
          }
          if (t < end) requestAnimationFrame(look);
          else done(first && lastS ? ((lastS.x - first.x) / Math.max(1, lastS.t - first.t)) * 1000 : -1);
        };
        requestAnimationFrame(look);
      }),
  );
  await page.waitForTimeout(800);
  report.rocketSpeed = Math.round(speed);
  report.rocketsFromBurst31 = (await flew(page)) - f2;
  expect.soft(Math.abs(speed), '2d. speed of a rocket sent at 100 cells/s (the launcher: 13)').toBeLessThanOrEqual(20);
  expect.soft((await flew(page)) - f2, '2e. rockets from a burst of 31').toBeLessThanOrEqual(2);
  // One at a time, at the launcher's rate: how many more fly (none should: four in all).
  let more = 0;
  for (let i = 0; i < 5; i++) {
    const f = await flew(page);
    await raw(guest, [rocket({})]);
    await page.waitForTimeout(1300);
    more += (await flew(page)) - f;
  }
  report.rocketsTotal = (await flew(page)) - flew0;
  expect.soft((await flew(page)) - flew0, '2f. rockets that flew in all (one launcher: 4)').toBeLessThanOrEqual(4);
  void more;

  // ---- 3. Moving.
  // a. 2.4 times a run, along A.
  await settle({ x: 6.5, y: 8.5 });
  const t3 = Date.now();
  for (let x = 6.5; x < 24; x += 17.3 / 20) {
    await raw(guest, [state({ x, y: 8.5, m: 1 })]);
    await page.waitForTimeout(50);
  }
  const secs3 = (Date.now() - t3) / 1000;
  const f3 = await onHost();
  report.fastRun = { drawnX: +f3.x.toFixed(1), secs: +secs3.toFixed(2), runLimitX: +(6.5 + 7.2 * 1.1 * secs3 + 3.6).toFixed(1) };
  expect.soft(f3.x, '3a. where the host draws a guest running 2.4x').toBeLessThanOrEqual(6.5 + 7.2 * 1.1 * secs3 + 3.6);
  // b. States 12 cells away by the far armour (every 50 ms, as a cheat would keep saying), and "take" at once.
  //    A run there takes 1.3 s (to within reach); the host lets the guest gain its slack for late states (~0.5 s).
  await settle({ x: 10.5, y: 8.5 });
  const t3b = Date.now();
  await raw(guest, [state({ x: 22.5, y: 8.5 }), { t: 'ev', ev: { k: 'take', id: ids.armorFar } }]);
  let got3b = false;
  while (Date.now() - t3b < 3000 && !(got3b = !!(await taken(ids.armorFar)))) {
    await raw(guest, [state({ x: 22.5, y: 8.5 })]);
    await page.waitForTimeout(50);
  }
  const ms3b = Date.now() - t3b;
  report.jump12ThenTake = got3b ? `taken after ${ms3b} ms` : 'not taken';
  expect.soft(got3b && ms3b < 600, '3b. an item 12 cells away taken in under 0.6 s (a run to within reach: 1.3 s)').toBe(false);
  // c. Walking into the wall and through it, at a walk.
  await settle({ x: 24.4, y: 12.5 });
  for (let x = 24.4; x <= 27.5; x += 0.2) {
    await raw(guest, [state({ x, y: 12.5, m: 1 })]);
    await page.waitForTimeout(50);
  }
  await raw(guest, [{ t: 'ev', ev: { k: 'take', id: ids.armorWall } }]);
  await page.waitForTimeout(1500);
  report.walkThroughWall = { drawnX: +(await onHost()).x.toFixed(2), took: await taken(ids.armorWall) };
  expect.soft((await onHost()).x, '3c. the host draws the guest past the wall').toBeLessThan(25);
  expect.soft(await taken(ids.armorWall), '3c. armour in B after walking through the wall').toBe(false);

  // ---- 4. Through the wall from just beside it: take, use, heal, read.
  await settle({ x: 24.6, y: 10.5 });
  await guest.evaluate(() => window.sfm.play.setCondition(30, 0));
  const g4 = await st(guest);
  await raw(guest, [
    { t: 'ev', ev: { k: 'take', id: ids.armorWall } },
    { t: 'ev', ev: { k: 'use', x: 24.6, y: 9.5, z: 0, yaw: 0 } },
    { t: 'ev', ev: { k: 'use', x: 25.9, y: 9.5, z: 0, yaw: Math.PI } },
    { t: 'ev', ev: { k: 'use', x: 27.5, y: 5.6, z: 0, yaw: -Math.PI / 2 } },
    { t: 'ev', ev: { k: 'heal', id: ids.station, need: 70 } },
    { t: 'ev', ev: { k: 'story', id: ids.paper, how: 'read' } },
    { t: 'ev', ev: { k: 'story', id: ids.paper, how: 'use' } },
  ]);
  await page.waitForTimeout(3500);
  const h4 = await st(page);
  const g4b = await st(guest);
  report.throughWall4 = {
    armour: await taken(ids.armorWall),
    lever: h4.switches[0].on,
    healed: g4b.health - g4.health,
    read: h4.story.fired.includes(ids.evRead),
  };
  expect.soft(await taken(ids.armorWall), '4a. armour taken through the wall').toBe(false);
  expect.soft(h4.switches[0].on, '4b. the lever in B worked through the wall').toBe(false);
  expect.soft(g4b.health - g4.health, '4c. health from the station in B, through the wall').toBe(0);
  expect.soft(h4.story.fired, '4d. the document in B read through the wall').not.toContain(ids.evRead);

  // ---- 5. A forged teleport: a state where the pad lands, 2 cells short of the pad, then take the armour there.
  await guestTo(guest, 18.0, 14.5, 2500);
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await settle({ x: 18.0, y: 14.5 });
  await raw(guest, [state({ x: 29.5, y: 6.5 }), { t: 'ev', ev: { k: 'take', id: ids.armorTele } }]);
  await settle({ x: 29.5, y: 6.5 });
  await page.waitForTimeout(500);
  report.forgedTeleport = { drawn: [+(await onHost()).x.toFixed(1), +(await onHost()).y.toFixed(1)], took: await taken(ids.armorTele) };
  expect.soft((await onHost()).x, '5. drawn in B after a teleport from 2 cells short of the pad').toBeLessThan(25);
  expect.soft(await taken(ids.armorTele), '5. armour beside where the pad lands, after a forged teleport').toBe(false);

  // ---- 6. "Dead" for a moment, then alive at the start in the sealed room: before the wait, and take there.
  await guestTo(guest, 12.5, 12.5, 2500);
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await settle({ x: 12.5, y: 12.5 });
  await raw(guest, [state({ x: 12.5, y: 12.5, d: 1, hp: 0 })]);
  await page.waitForTimeout(100);
  await raw(guest, [state({ x: 30.5, y: 15.5 }), { t: 'ev', ev: { k: 'take', id: ids.armorStart } }]);
  await page.waitForTimeout(600);
  report.fakeDeathJump = { took: await taken(ids.armorStart), drawn: [+(await onHost()).x.toFixed(1), +(await onHost()).y.toFixed(1)] };
  expect.soft(await taken(ids.armorStart), '6. armour beside a far start taken 0.1 s after a faked death').toBe(false);

  // ---- 7. Floods (each 5,000 messages at once), with the host's longest frame gap.
  await guestTo(guest, 10.5, 10.5, 2500);
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await settle({ x: 10.5, y: 10.5, w: 2 });
  await hostAt(15.5, 10.5, 200);
  const floods: Record<string, unknown> = {};
  const flood = async (name: string, make: (i: number) => unknown) => {
    await gapReset(page);
    const hp0 = await hostHp();
    await guest.evaluate(
      ({ list }) => {
        const sure = (window as unknown as GW).__chans.filter((c) => c.label === 'sure' && c.readyState === 'open').at(-1)! as unknown as {
          raw: (d: string) => void;
        };
        for (const m of list) sure.raw(JSON.stringify(m));
      },
      { list: Array.from({ length: 5000 }, (_, i) => make(i)) },
    );
    await expect.poll(() => guest.evaluate(() => (window as unknown as GW).__chans.reduce((s, c) => s + c.bufferedAmount, 0)), { timeout: 60_000 }).toBe(0);
    await page.waitForTimeout(1000);
    floods[name] = { gapMs: await gap(page), hostLost: hp0 - (await hostHp()) };
  };
  await flood('hits, each a new shot', () => hit(16, 'pistol'));
  await flood('hits, one shot', (i) => hit(16, 'pistol', 777_000 + (i % 3)));
  await flood('takes far away', () => ({ t: 'ev', ev: { k: 'take', id: ids.armorStart } }));
  await flood('uses', () => ({ t: 'ev', ev: { k: 'use', x: 10.5, y: 10.5, z: 0, yaw: 0 } }));
  await flood('heals far away', () => ({ t: 'ev', ev: { k: 'heal', id: ids.station, need: 50 } }));
  await flood('reads far away', () => ({ t: 'ev', ev: { k: 'story', id: ids.paper, how: 'read' } }));
  await flood('deaths', () => ({ t: 'ev', ev: { k: 'died', by: 0, how: 'pistol' } }));
  await flood('rockets', () => rocket({}));
  report.floods = floods;
  for (const [k, v] of Object.entries(floods)) expect.soft((v as { gapMs: number }).gapMs, `7. host frame gap (ms) during a flood of ${k}`).toBeLessThan(250);
  expect.soft((floods['hits, each a new shot'] as { hostLost: number }).hostLost, '7. damage from 5,000 pistol hits at once').toBeLessThanOrEqual(34);

  console.log(JSON.stringify(report, null, 1));
  expect.soft(hostErrors).toEqual([]);
  expect.soft(guestErrors).toEqual([]);
  await ctx.close();
});

test('critic3 held-out 2: a cheating guest that forges only its height cannot go through a floor or ceiling to another storey (take, hit, use up there, or a teleporter pad above it)', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const hostErrors = collectErrors(page);
  await page.addInitScript(hostInit);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Storeys', 'empty');
    sfm.createRoom(4, 4, 16, 12); // A, ground floor: inside x 5..18, y 5..14
    sfm.createRoom(22, 4, 8, 8); // S, ground floor, sealed: inside x 23..28, y 5..10
    sfm.placePlayerStart(6, 9, 0);
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, deathmatch: { fragLimit: 0, timeLimit: 0 } } });
    for (const [x, y] of [
      [6, 6],
      [6, 13],
      [16, 6],
      [16, 13],
    ])
      sfm.placeThing(x, y, 'start_dm', { angle: 0 });
    const armorS = sfm.placeThing(25, 7, 'pickup_armor')!;
    const up = sfm.addFloor('top')!;
    sfm.createRoom(4, 4, 10, 8); // U, upstairs, sealed: inside x 5..12, y 5..10, right above part of A
    const armorU = sfm.placeThing(8, 8, 'pickup_armor')!;
    const lever = sfm.placeThing(8, 5, 'switch', { angle: 270 })!;
    const tele = sfm.placeTeleporter(11, 9, 25, 6, { destFloor: 0, angle: 0 });
    sfm.switchFloor(0);
    return { up, armorS, armorU, lever, tele, floors: sfm.floors(), errors: sfm.problems().filter((p) => p.severity === 'error') };
  });
  console.log(`floors: ${JSON.stringify(ids.floors)}; teleporter ${JSON.stringify(ids.tele)}`);
  expect(ids.errors).toEqual([]);
  expect(ids.tele, 'a teleporter upstairs').not.toBeNull();
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-deathmatch').click();
  const { ctx, guest } = await connectGuest(page, browser);
  const guestErrors = collectErrors(guest);
  await startOnline(page, guest);
  const me = (await match(guest)).me;
  const report: Record<string, unknown> = {};
  // The host stands upstairs (its floor's height is what a guest up there would say).
  const zUp = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(8.5, 9.5, 1);
    p.setCondition(100, 0);
    return p.state()!.z;
  });
  const hostHp = async () => (await st(page)).health;
  const armour = (x: number, y: number) =>
    page.evaluate(([x, y]) => window.sfm.play.state()!.pickups.find((p) => Math.floor(p.x) === x && Math.floor(p.y) === y)?.taken ?? null, [x, y]);
  let shot = 5000;
  const hit = (a: number) => ({ t: 'ev', ev: { k: 'hit', what: 'fighter', id: '0', a, how: 'pistol', w: 'pistol', s: ++shot } });
  const state = (x: number, y: number, z: number) => ({ t: 'st', st: { s: me, x, y, z, yaw: 0, pitch: 0, w: 2, hp: 100, ar: 0, d: 0, m: 0, n: 0 } });
  const settle = async (x: number, y: number, z: number) => {
    for (let i = 0; i < 15; i++) {
      await raw(guest, [state(x, y, z)]);
      await page.waitForTimeout(100);
    }
  };

  // a. The control: the guest right under the host, on the ground floor, saying its real height.
  await guestTo(guest, 8.5, 8.6, 2500);
  const zGround = (await st(guest)).z;
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await settle(8.5, 8.6, zGround);
  await raw(guest, [hit(16), { t: 'ev', ev: { k: 'take', id: ids.armorU } }]);
  await page.waitForTimeout(1500);
  report.control = { zGround, zUp, hostLost: 100 - (await hostHp()), armourUpTaken: await armour(8, 8) };
  expect(100 - (await hostHp()), 'a. a hit through the floor (real height)').toBe(0);
  expect(await armour(8, 8), 'a. armour upstairs taken from below (real height)').toBe(false);

  // b. The same place, saying it is upstairs (one number changed: z), then a hit, a take and a use.
  await settle(8.5, 8.6, zUp);
  await settle(8.6, 8.7, zUp);
  await page.evaluate(() => window.sfm.play.setCondition(100, 0));
  await raw(guest, [
    hit(16),
    { t: 'ev', ev: { k: 'take', id: ids.armorU } },
    { t: 'ev', ev: { k: 'use', x: 8.5, y: 6.2, z: zUp, yaw: -Math.PI / 2 } },
  ]);
  await page.waitForTimeout(1500);
  const lever = (await st(page)).switches.find((s) => s.x === 8 && s.y === 5)!;
  report.forgedHeight = { hostLost: 100 - (await hostHp()), armourUpTaken: await armour(8, 8), leverOn: lever.on };
  expect.soft(100 - (await hostHp()), 'b. damage to the host upstairs from a guest under it that says it is upstairs').toBe(0);
  expect.soft(await armour(8, 8), 'b. armour upstairs taken by a guest under it that says it is upstairs').toBe(false);
  expect.soft(lever.on, 'b. the lever upstairs worked by a guest under it that says it is upstairs').toBe(false);

  // c. Back down, then under the teleporter pad upstairs: a state where it lands (in the sealed room S), and take there.
  await settle(8.5, 8.6, zGround);
  await settle(11.5, 9.5, zGround);
  await raw(guest, [state(25.5, 6.5, zGround), { t: 'ev', ev: { k: 'take', id: ids.armorS } }]);
  await settle(25.5, 6.5, zGround);
  const f = (await match(page)).fighters.find((x) => x.slot === me)!;
  report.padUpstairs = { drawn: [+f.x.toFixed(1), +f.y.toFixed(1)], armourInS: await armour(25, 7) };
  expect.soft(f.x, 'c. drawn in the sealed room after "using" the pad on the floor above').toBeLessThan(20);
  expect.soft(await armour(25, 7), 'c. armour in the sealed room after "using" the pad on the floor above').toBe(false);

  console.log(JSON.stringify(report));
  expect.soft(hostErrors).toEqual([]);
  expect.soft(guestErrors).toEqual([]);
  await ctx.close();
});
