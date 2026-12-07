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
 *      host now refuses by design) and a 9-cell move (the host's idea of a guest now moves no faster than a run).
 *   8. Co-op on a 150 ms line: an honest guest slips through a lever door just as the host closes it. Is it believed
 *      on the far side, or stuck in the doorway on the host (and the door jammed half open above it)?
 *   9. Deathmatch on critic 1's held-out 1 map (four starts in room A, room B behind a lever door): does anyone start
 *      or come back in room B, which they cannot leave?
 */
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { collectErrors, markMapsFor, titleButton, type MpMode } from './helpers';
import { NET_PROTOCOL } from '../../src/net/protocol';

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
          if (o.stop) {
            if ((w as unknown as { __realTime?: boolean }).__realTime) p.holdTime(false);
            return (performance.now() - t0) / 1000;
          }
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
    // (With __realTime, the guest's game runs on by itself between drives, as a real guest's does.)
    if ((w as unknown as { __realTime?: boolean }).__realTime) p.holdTime(false);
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

async function openMultiplayer(page: Page, name: string, mode: MpMode = 'coop') {
  // Spec 1 §6.1: the title screen offers a mode only when a map is for it.
  await markMapsFor(page, mode);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(titleButton(mode)).click();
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
    // Grenades and cells for weapons the guest has not got (so only "has it the weapon?" can stop those shots).
    sfm.placeThing(8, 12, 'ammo_grenades');
    sfm.placeThing(8, 13, 'ammo_cells');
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
  await openMultiplayer(page, 'Hosty', 'deathmatch');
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
    page.evaluate(([x, y]) => window.sfm.play.state()!.pickups.find((p) => Math.floor(p.x) === x && Math.floor(p.y) === y)?.taken ?? null, at[id]);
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

  // ---- 2. Rockets. First (honestly) grenades and cells, but no grenade launcher or plasma rifle.
  await hostAt(16.5, 10.5, 200);
  await guestTo(guest, 8.5, 12.5, 1500);
  await guestTo(guest, 8.5, 13.5, 1500);
  const ammo2 = (await st(guest)).reserve;
  report.ammoWithoutWeapons = { grenades: ammo2.grenades, cells: ammo2.cells };
  expect.soft(ammo2.grenades + ammo2.cells, '2. the guest took grenades and cells (it has neither weapon)').toBeGreaterThan(0);
  await guestTo(guest, 10.5, 10.5, 2500);
  await guest.evaluate(() => window.sfm.play.holdTime(true));
  await settle({ x: 10.5, y: 10.5 });
  const g2 = await st(guest);
  const rocket = (o: Record<string, number | string>) => ({
    t: 'ev',
    ev: { k: 'rocket', x: 10.9, y: 10.5, z: g2.eyeZ - 0.6, vx: 13, vy: 0, vz: 0, w: 'rocket', p: 1, ...o },
  });
  const flew0 = await flew(page);
  await raw(guest, [rocket({}), rocket({ w: 'nonsense' }), rocket({ w: 'pistol' }), rocket({ w: 'plasma' }), rocket({ w: 'grenade' })]);
  await page.waitForTimeout(1200);
  report.rocketsWithoutLauncher = (await flew(page)) - flew0;
  expect
    .soft(
      (await flew(page)) - flew0,
      '2a. rockets with no launcher, an unknown weapon, a pistol, a plasma rifle and grenade launcher it has not got (it has their ammunition)',
    )
    .toBe(0);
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
  await openMultiplayer(page, 'Hosty', 'deathmatch');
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
  await raw(guest, [hit(16), { t: 'ev', ev: { k: 'take', id: ids.armorU } }]);
  await page.waitForTimeout(1500);
  // Then (still "upstairs") over to the lever up there, and Use.
  await settle(8.5, 6.3, zUp);
  await raw(guest, [{ t: 'ev', ev: { k: 'use', x: 8.5, y: 6.3, z: zUp, yaw: -Math.PI / 2 } }]);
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

/** Every weapon a pickup gives, in the order the guest walks over them (row y 6, x 6 onwards). */
const ALL_WEAPONS = [
  'axe',
  'magnum',
  'shotgun',
  'double',
  'rifle',
  'smg',
  'minigun',
  'rocket',
  'grenade',
  'sniper',
  'plasma',
  'longbow',
  'crossbow',
  'repeater',
];
const FLYING = new Set(['rocket', 'grenade', 'plasma', 'longbow', 'crossbow', 'repeater']);

test('critic3 held-out 3: an honest co-op guest at 0, 50 and 150 ms each way (jitter, 5% loss) picks up every weapon, switches straight to each and fires, with damage and speed power-ups: refused damage and rubber-banding', async ({
  page,
  browser,
}) => {
  test.setTimeout(900_000);
  const hostErrors = collectErrors(page);
  await page.addInitScript(hostInit);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async (weapons) => {
    const sfm = window.sfm;
    await sfm.newProject('Honest 3', 'empty');
    sfm.createRoom(4, 4, 26, 16, { roomHeight: 16 }); // inside x 5..28, y 5..18
    sfm.placePlayerStart(5, 17, 0);
    sfm.placeThing(6, 17, 'start_coop', { angle: 0 });
    sfm.setGameSettings({
      multiplayer: { enabled: true, internet: false, coop: { respawnTime: 2 } },
      enemies: { demon: { health: 10000, damage: 0, speed: 0, aggression: 0 } },
      player: { startAmmo: { bullets: 300, shells: 60, rockets: 30, heavy: 60, grenades: 30, cells: 300, arrows: 60, bolts: 40 } },
      // Power-ups that outlast the test: the guest's runs cross the later sets, so one take may serve all three line speeds.
      powerups: { damage: { seconds: 600 }, speed: { seconds: 600 } },
    });
    const demons = [sfm.placeThing(25, 9, 'enemy_demon')!, sfm.placeThing(25, 12, 'enemy_demon')!, sfm.placeThing(25, 15, 'enemy_demon')!];
    weapons.forEach((w, i) => sfm.placeThing(6 + i, 6, `weapon_${w}`));
    // Power-ups, one set for each line speed.
    for (let i = 0; i < 3; i++) {
      sfm.placeThing(6 + i * 2, 9, 'power_damage');
      sfm.placeThing(6 + i * 2, 11, 'power_speed');
    }
    return { demons, errors: sfm.problems().filter((p) => p.severity === 'error') };
  }, ALL_WEAPONS);
  expect(ids.errors).toEqual([]);
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  const { ctx, guest } = await connectGuest(page, browser, driverInit);
  const guestErrors = collectErrors(guest);
  await startOnline(page, guest);
  await guest.evaluate(() => ((window as unknown as { __realTime: boolean }).__realTime = true));
  const me = (await match(guest)).me;
  await page.evaluate(() => window.sfm.play.teleport(5.5, 17.5));
  const demonHp = () => page.evaluate(() => window.sfm.play.state()!.enemies.reduce((s, e) => s + e.health, 0));
  const report: Record<string, unknown> = {};

  // Pick up every weapon (walking along the row), on a perfect line.
  await drive(guest, { secs: 6, to: [6.5, 7.5], stop: true, run: true });
  const tTake: number[] = [];
  for (let i = 0; i < ALL_WEAPONS.length; i++) {
    const t0 = Date.now();
    await drive(guest, { secs: 3, to: [6.5 + i, 6.5], stop: true });
    const w = ALL_WEAPONS[i];
    await expect.poll(async () => (await st(guest)).owned, { timeout: 5000, message: `guest: got the ${w}` }).toContain(w);
    tTake.push(Date.now() - t0);
  }
  report.takeMs = tTake;

  const all: Record<string, Record<string, unknown>> = {};
  for (const [k, lag] of [0, 50, 150].entries()) {
    await setNet(guest, lag ? { lag, jitter: 40, loss: 0.05 } : { lag: 0, jitter: 0, loss: 0 });
    const r: Record<string, unknown> = {};
    // The damage power-up, then the speed power-up and a run across the room, tracked on both sides.
    await drive(guest, { secs: 6, to: [6.5 + k * 2, 9.5], stop: true, run: true });
    await expect.poll(async () => (await st(guest)).powers.map((p) => p.id), { timeout: 5000 }).toContain('damage');
    await drive(guest, { secs: 4, to: [6.5 + k * 2, 11.5], stop: true, run: true });
    await expect.poll(async () => (await st(guest)).powers.map((p) => p.id), { timeout: 5000 }).toContain('speed');
    await guest.evaluate(() => ((window as unknown as { __track: unknown[] }).__track = []));
    const [hostSeen] = await Promise.all([
      hostTrack(page, me, 7),
      (async () => {
        await drive(guest, { secs: 3, to: [20.5, 16.5], stop: true, run: true });
        await drive(guest, { secs: 3, to: [12.5, 6.5], stop: true, run: true, strafe: 1 });
        await drive(guest, { secs: 1.5, to: [14.5, 12.5], stop: true, run: true });
      })(),
    ]);
    const guestSeen = await guest.evaluate(() => (window as unknown as { __track: [number, number, number][] }).__track);
    await guest.evaluate(() => ((window as unknown as { __track: unknown }).__track = null));
    r.speedRun = offPath(hostSeen, guestSeen, lag + 450);
    // Each weapon: switch to it and fire at once, at a demon of its own for each line speed (one lasts one speed's
    // shots; the axe walks up to it first).
    const ty = [9.5, 12.5, 15.5][k];
    const per: Record<string, { sent: number; done: number; rockets?: number; flew?: number }> = {};
    for (const w of ['pistol', ...ALL_WEAPONS]) {
      if (w === 'axe') await drive(guest, { secs: 4, to: [24.2, ty], stop: true, run: true });
      else await drive(guest, { secs: 4, to: [14.5, ty], stop: true, run: true });
      await drive(guest, { secs: 0.4, aim: [25.5, ty] });
      await page.waitForTimeout(400 + 2 * lag);
      const hp0 = await demonHp();
      const s0 = await sentCounts(guest);
      const f0 = await flew(page);
      for (let c = 0; c < 3; c++) {
        await drive(guest, { secs: 1, aim: [25.5, ty], fire: true, ...(c === 0 ? { weapon: w } : {}) });
        await drive(guest, { secs: 0.35, aim: [25.5, ty] });
      }
      await page.waitForTimeout((FLYING.has(w) ? 3500 : 1500) + 2 * lag);
      const s1 = await sentCounts(guest);
      per[w] = { sent: (s1[`hitSum:${w}`] ?? 0) - (s0[`hitSum:${w}`] ?? 0), done: hp0 - (await demonHp()) };
      if (FLYING.has(w)) {
        per[w].rockets = (s1[`rocket:${w}`] ?? 0) - (s0[`rocket:${w}`] ?? 0);
        per[w].flew = (await flew(page)) - f0;
      }
    }
    r.weapons = per;
    const hitscan = Object.entries(per).filter(([w]) => !FLYING.has(w));
    const sent = hitscan.reduce((s, [, v]) => s + v.sent, 0);
    const done = hitscan.reduce((s, [, v]) => s + Math.min(v.sent, v.done), 0);
    const rockets = Object.values(per).reduce((s, v) => s + (v.rockets ?? 0), 0);
    const flewN = Object.values(per).reduce((s, v) => s + (v.flew ?? 0), 0);
    r.hitscanRefusedPct = Math.round((1000 * (sent - done)) / Math.max(1, sent)) / 10;
    r.flyingRefused = `${rockets - flewN} of ${rockets}`;
    all[`lag ${lag}`] = r;
    console.log(`lag ${lag}: ${JSON.stringify(r)}`);
    expect.soft(r.hitscanRefusedPct as number, `lag ${lag}: % of honest hit damage refused`).toBeLessThan(3);
    expect.soft(rockets - flewN, `lag ${lag}: honest flying shots refused, of ${rockets}`).toBeLessThanOrEqual(Math.ceil(rockets * 0.03));
    for (const [w, v] of Object.entries(per)) if (!FLYING.has(w)) expect.soft(v.sent, `lag ${lag}: the ${w} hit on the guest's screen`).toBeGreaterThan(0);
    expect
      .soft((r.speedRun as { p95: number }).p95, `lag ${lag}: rubber-banding: 95% of the host's view within this many cells of the guest's path`)
      .toBeLessThan(1);
  }
  report.lines = all;
  console.log(JSON.stringify(report));
  expect.soft(hostErrors).toEqual([]);
  expect.soft(guestErrors).toEqual([]);
  await ctx.close();
});

test('critic3 held-out 4: deathmatch at 0, 50 and 150 ms each way (jitter, 5% loss): automatic weapons and the double-barrel at a host dodging round a pillar, and a guest that dies, comes back and fires at once', async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  const hostErrors = collectErrors(page);
  await page.addInitScript(hostInit);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('DM honest 3', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 16 }); // inside x 5..24, y 5..16
    sfm.paint([{ x: 16, y: 10 }], 'wall');
    sfm.placePlayerStart(6, 10, 0);
    sfm.setGameSettings({
      multiplayer: { enabled: true, internet: false, deathmatch: { fragLimit: 0, timeLimit: 0, weaponsStay: true } },
      player: { startAmmo: { bullets: 300, shells: 60, rockets: 0, heavy: 0, grenades: 0, cells: 0, arrows: 0, bolts: 0 } },
    });
    for (const [x, y] of [
      [6, 6],
      [6, 15],
    ])
      sfm.placeThing(x, y, 'start_dm', { angle: 0 });
    sfm.placeThing(9, 9, 'weapon_rifle');
    sfm.placeThing(9, 10, 'weapon_minigun');
    sfm.placeThing(9, 11, 'weapon_smg');
    sfm.placeThing(9, 12, 'weapon_double');
    // Beside each start, for coming back: a double-barrel to take at once.
    sfm.placeThing(7, 6, 'weapon_double');
    sfm.placeThing(7, 15, 'weapon_double');
  });
  await openMultiplayer(page, 'Hosty', 'deathmatch');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-deathmatch').click();
  const { ctx, guest } = await connectGuest(page, browser, driverInit);
  const guestErrors = collectErrors(guest);
  await startOnline(page, guest);
  await guest.evaluate(() => ((window as unknown as { __realTime: boolean }).__realTime = true));
  const me = (await match(guest)).me;
  await page.evaluate(() => {
    window.sfm.play.teleport(18.5, 10.5);
    window.sfm.play.setCondition(200, 0);
  });
  for (const y of [9.5, 10.5, 11.5, 12.5]) await drive(guest, { secs: 4, to: [9.5, y], stop: true });
  await expect.poll(async () => (await st(guest)).owned, { timeout: 5000 }).toEqual(expect.arrayContaining(['rifle', 'minigun', 'smg', 'double']));
  await drive(guest, { secs: 3, to: [11.5, 11.5], stop: true });
  const report: Record<string, unknown> = {};

  /** The host dodges (its game held and stepped here) for `secs`, keeping a tally of the damage it takes. */
  const hostDodges = (secs: number) =>
    page.evaluate(async (secs) => {
      const p = window.sfm.play;
      p.holdTime(true);
      const t0 = performance.now();
      let last = t0;
      let prev = p.state()!.health;
      let taken = 0;
      while (performance.now() - t0 < secs * 1000) {
        await new Promise((r) => setTimeout(r, 16));
        const now = performance.now();
        const s = p.state()!;
        if (s.dead) {
          taken += prev;
          p.simulate({}, 4);
          p.respawn();
          p.teleport(18.5, 10.5);
          p.setCondition(200, 0);
          prev = 200;
          last = performance.now();
          continue;
        }
        if (s.health < prev) taken += prev - s.health;
        if (s.health < 120) p.setCondition(200, 0);
        const want = Math.sin(((now - t0) / 1000) * 1.6) * 2 + 10.5;
        p.face(180);
        p.simulate({ strafe: want > s.y + 0.1 ? -1 : want < s.y - 0.1 ? 1 : 0 }, Math.min(0.05, (now - last) / 1000));
        prev = p.state()!.health;
        last = now;
      }
      p.holdTime(false);
      return taken;
    }, secs);
  /** The guest shoots at the host as it sees it, with this weapon, for `secs`. */
  const guestShoots = (w: string, secs: number) =>
    guest.evaluate(
      async ({ w, secs }) => {
        const p = window.sfm.play;
        p.holdTime(true);
        const t0 = performance.now();
        let last = t0;
        let first = true;
        while (performance.now() - t0 < secs * 1000) {
          await new Promise((r) => setTimeout(r, 16));
          const now = performance.now();
          const s = p.state()!;
          const h = p.match()!.fighters.find((f) => f.slot === 0)!;
          p.face((Math.atan2(h.y - s.y, h.x - s.x) * 180) / Math.PI);
          p.simulate({ fire: true, ...(first ? { weapon: w } : {}) } as never, Math.min(0.05, (now - last) / 1000));
          first = false;
          last = now;
        }
      },
      { w, secs },
    );
  for (const lag of [0, 50, 150]) {
    await setNet(guest, lag ? { lag, jitter: 40, loss: 0.05 } : { lag: 0, jitter: 0, loss: 0 });
    const r: Record<string, unknown> = {};
    if (lag) {
      // A deathmatch death took its weapons: it takes them again (on this line).
      for (const y of [9.5, 10.5, 11.5, 12.5]) await drive(guest, { secs: 4, to: [9.5, y], stop: true });
      await expect.poll(async () => (await st(guest)).owned, { timeout: 5000 }).toEqual(expect.arrayContaining(['rifle', 'minigun', 'smg', 'double']));
      await drive(guest, { secs: 3, to: [11.5, 11.5], stop: true });
    }
    for (const w of ['rifle', 'minigun', 'smg', 'double']) {
      await page.waitForTimeout(500);
      const s0 = await sentCounts(guest);
      const [taken] = await Promise.all([hostDodges(6.5 + (2 * lag) / 1000), guestShoots(w, 6)]);
      await page.waitForTimeout(800 + 2 * lag);
      const s1 = await sentCounts(guest);
      const sent = (s1[`hitSum:${w}`] ?? 0) - (s0[`hitSum:${w}`] ?? 0);
      r[w] = { sent, taken, refusedPct: Math.round((1000 * (sent - Math.min(sent, taken))) / Math.max(1, sent)) / 10 };
    }
    // Dies, comes back at a start, takes the double-barrel beside it and fires at once at the host.
    await guest.evaluate(() => window.sfm.play.damage(1000));
    await drive(guest, { secs: 1.6 });
    await guest.evaluate(() => window.sfm.play.respawn());
    const back = await st(guest);
    const tBack = Date.now();
    await drive(guest, { secs: 3, to: [7.5, back.y], stop: true });
    await expect.poll(async () => (await st(guest)).owned, { timeout: 5000 }).toContain('double');
    const takeMs = Date.now() - tBack;
    await page.evaluate((y) => {
      window.sfm.play.teleport(10.5, y);
      window.sfm.play.setCondition(200, 0);
    }, back.y);
    await page.waitForTimeout(300);
    const s2 = await sentCounts(guest);
    const hp0 = (await st(page)).health;
    await drive(guest, { secs: 0.4, aim: [10.5, back.y], fire: true, weapon: 'double', shots: 1 });
    await page.waitForTimeout(800 + 2 * lag);
    const s3 = await sentCounts(guest);
    r.backThenDouble = { takeMs, sent: (s3['hitSum:double'] ?? 0) - (s2['hitSum:double'] ?? 0), taken: hp0 - (await st(page)).health };
    await drive(guest, { secs: 3, to: [11.5, 11.5], stop: true });
    await page.evaluate(() => {
      window.sfm.play.teleport(18.5, 10.5);
      window.sfm.play.setCondition(200, 0);
    });
    report[`lag ${lag}`] = r;
    console.log(`lag ${lag}: ${JSON.stringify(r)}`);
    for (const w of ['rifle', 'minigun', 'smg', 'double']) {
      const v = r[w] as { sent: number; refusedPct: number };
      expect.soft(v.sent, `lag ${lag}: the ${w} hit the host`).toBeGreaterThan(20);
      expect.soft(v.refusedPct, `lag ${lag}: % of the ${w}'s honest damage refused`).toBeLessThan(3);
    }
    const b = r.backThenDouble as { sent: number; taken: number };
    expect.soft(b.taken, `lag ${lag}: the double-barrel right after coming back: damage taken of ${b.sent} sent`).toBeGreaterThanOrEqual(b.sent * 0.97);
  }
  console.log(JSON.stringify(report));
  expect.soft(hostErrors).toEqual([]);
  expect.soft(guestErrors).toEqual([]);
  await ctx.close();
});

test('critic3 held-out 5: co-op on a 150 ms line: the host on its pause menu, coming back at once (respawn time 0), and the second map of a campaign', async ({
  page,
  browser,
}) => {
  test.setTimeout(420_000);
  const hostErrors = collectErrors(page);
  await page.addInitScript(hostInit);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Campaign 3', 'empty');
    const build = (second: boolean) => {
      sfm.createRoom(4, 4, 18, 10, { roomHeight: 16 }); // inside x 5..20, y 5..12
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(6, 10, 'start_coop', { angle: 0 });
      sfm.placeThing(19, 8, 'enemy_demon');
      sfm.placeThing(20, 12, 'exit');
      if (!second) {
        sfm.placeThing(9, 8, 'weapon_double');
        sfm.placeThing(7, 10, 'pickup_armor');
        sfm.placeThing(9, 11, 'weapon_rocket');
      } else sfm.placeThing(8, 10, 'weapon_rocket');
    };
    const m1 = sfm.getLevel()!.id;
    build(false);
    const m2 = sfm.addMap('empty', 'Second map');
    sfm.switchMap(m2);
    build(true);
    sfm.switchMap(m1);
    const ep = sfm.story.addEpisode('Episode', [m1, m2]);
    sfm.story.addCampaign('Campaign', [ep]);
    sfm.setGameSettings({
      // TDY: new co-op games have "down, not out" (revive) on: a player who dies waits to be revived instead; this test is about dying and coming back, so it turns that off.
      multiplayer: { enabled: true, internet: false, coop: { respawnTime: 0, keepWeapons: true, revive: false } },
      enemies: { demon: { health: 10000, damage: 0, speed: 0, aggression: 0 } },
      // Shells and rockets to start with (and to come back with), so the double-barrel fires after a death too.
      player: { startAmmo: { bullets: 50, shells: 20, rockets: 4, heavy: 0, grenades: 0, cells: 0, arrows: 0, bolts: 0 } },
    });
    return { m1, m2, errors: sfm.problems().filter((p) => p.severity === 'error') };
  });
  expect(ids.errors).toEqual([]);
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-campaign').click();
  const { ctx, guest } = await connectGuest(page, browser, driverInit);
  const guestErrors = collectErrors(guest);
  await startOnline(page, guest);
  const me = (await match(guest)).me;
  await setNet(guest, { lag: 150, jitter: 40, loss: 0.05 });
  await page.evaluate(() => window.sfm.play.teleport(5.5, 5.5));
  const demonHp = (p: Page) => p.evaluate(() => window.sfm.play.state()!.enemies.reduce((s, e) => s + e.health, 0));
  const report: Record<string, unknown> = {};
  /** Fire `w` (switching to it at once) at the demon `n` times; what was sent and what the host took off. */
  const volley = async (w: string, n: number) => {
    await drive(guest, { secs: 0.4, aim: [19.5, 8.5] });
    await page.waitForTimeout(700);
    const hp0 = await demonHp(page);
    const s0 = await sentCounts(guest);
    for (let i = 0; i < n; i++) {
      await drive(guest, { secs: 1, aim: [19.5, 8.5], fire: true, ...(i === 0 ? { weapon: w } : {}) });
      await drive(guest, { secs: 0.6, aim: [19.5, 8.5] });
    }
    await page.waitForTimeout(2500);
    const s1 = await sentCounts(guest);
    return {
      sent: (s1[`hitSum:${w}`] ?? 0) - (s0[`hitSum:${w}`] ?? 0),
      rockets: (s1[`rocket:${w}`] ?? 0) - (s0[`rocket:${w}`] ?? 0),
      done: hp0 - (await demonHp(page)),
    };
  };

  // 1. The host opens its pause menu (online games run on); the guest takes the double-barrel and the launcher, and fires both.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  report.hostPauseMenu = await page.getByTestId('play-resume').isVisible();
  await drive(guest, { secs: 5, to: [9.5, 8.5], stop: true });
  await drive(guest, { secs: 5, to: [9.5, 11.5], stop: true });
  await expect.poll(async () => (await st(guest)).owned, { timeout: 5000 }).toEqual(expect.arrayContaining(['double', 'rocket']));
  await drive(guest, { secs: 4, to: [12.5, 8.5], stop: true });
  report.pausedDouble = await volley('double', 2);
  report.pausedRocket = await volley('rocket', 2);
  if (report.hostPauseMenu) await page.getByTestId('play-resume').click();
  const pd = report.pausedDouble as { sent: number; done: number };
  expect.soft(pd.sent, '1. the double-barrel hit (host on its pause menu)').toBeGreaterThan(0);
  expect.soft(pd.done, `1. damage the host counted from the double-barrel, of ${pd.sent}`).toBeGreaterThanOrEqual(pd.sent * 0.97);
  const pr = report.pausedRocket as { rockets: number; done: number };
  expect.soft(pr.rockets, '1. rockets fired (host on its pause menu)').toBeGreaterThan(0);
  expect.soft(pr.done, `1. rockets hurt (host on its pause menu), ${pr.rockets} fired`).toBeGreaterThan(30 * pr.rockets);

  // 2. Respawn time 0: the guest dies in the middle of the room and is back at its start at once.
  await drive(guest, { secs: 4, to: [15.5, 11.5], stop: true });
  await page.waitForTimeout(800);
  await guest.evaluate(() => window.sfm.play.damage(1000));
  await guest.evaluate(() => ((window as unknown as { __track: unknown[] }).__track = []));
  const [seen] = await Promise.all([hostTrack(page, me, 4), drive(guest, { secs: 4 })]);
  const back = await st(guest);
  const track = await guest.evaluate(() => (window as unknown as { __track: [number, number, number][] }).__track);
  await guest.evaluate(() => ((window as unknown as { __track: unknown }).__track = null));
  const late = seen.filter(([t]) => t > seen[0][0] + 1500);
  const worst = Math.max(0, ...late.map(([, x, y]) => Math.hypot(x - back.x, y - back.y)));
  report.respawn0 = {
    back: [+back.x.toFixed(1), +back.y.toFixed(1)],
    dead: back.dead,
    hostSamples: seen.length,
    worstOffAfter1500ms: +worst.toFixed(2),
    path: offPath(seen, track, 600),
  };
  expect(back.dead, '2. the guest is back').toBe(false);
  expect.soft(worst, '2. the host draws the guest where it came back (1.5 s on), cells off').toBeLessThan(0.6);
  // At once: the armour beside the start, and a double-barrel shot.
  const tA = Date.now();
  await drive(guest, { secs: 3, to: [7.5, 10.5], stop: true });
  await expect.poll(async () => (await st(guest)).armor, { timeout: 6000 }).toBeGreaterThan(0);
  report.armourAfterBackMs = Date.now() - tA;
  report.ownsAfterBack = (await st(guest)).owned;
  // (Within the double-barrel's reach of the demon, as for the first volleys.)
  await drive(guest, { secs: 4, to: [12.5, 8.5], stop: true, run: true });
  const gb = await st(guest);
  const shotsBefore = gb.shots;
  report.backAmmo = { shells: gb.reserve.shells, weapon: gb.weapon, dead: gb.dead };
  // (Two bursts: the double-barrel it kept is empty, so it reloads first.)
  report.backDouble = await volley('double', 2);
  const ga = await st(guest);
  report.backAfter = { shots: ga.shots - shotsBefore, weapon: ga.weapon, shells: ga.reserve.shells };
  const bd = report.backDouble as { sent: number; done: number };
  expect.soft(bd.sent, '2. the double-barrel fired right after coming back (weapons kept in co-op)').toBeGreaterThan(0);
  expect.soft(bd.done, `2. the double-barrel right after coming back: damage counted of ${bd.sent}`).toBeGreaterThanOrEqual(bd.sent * 0.97);

  // 3. The exit; the host goes on to the second map.
  await drive(guest, { secs: 6, to: [20.5, 12.5], stop: true, run: true });
  await expect.poll(async () => (await st(page)).finished, { timeout: 8000 }).toBe(true);
  await expect(page.getByTestId('match-next')).toBeEnabled({ timeout: 10_000 });
  await page.getByTestId('match-next').click();
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.state()?.finished ?? true)) === false, { timeout: 30_000 }).toBe(true);
  await expect.poll(async () => guest.evaluate(() => window.sfm.play.state()?.finished ?? true), { timeout: 30_000 }).toBe(false);
  await page.waitForTimeout(2000);
  await page.evaluate(() => window.sfm.play.teleport(5.5, 5.5));
  const g2 = await st(guest);
  report.secondMapGuestOwns = g2.owned;
  // Whatever the guest carries in (its own game decides), it fires it at once; then the launcher on this map.
  const carried = g2.owned.filter((w) => w !== 'knife');
  const secondMap: Record<string, unknown> = {};
  await drive(guest, { secs: 4, to: [12.5, 8.5], stop: true });
  for (const w of carried) secondMap[w] = await volley(w, 1);
  await drive(guest, { secs: 5, to: [8.5, 10.5], stop: true });
  await expect.poll(async () => (await st(guest)).owned, { timeout: 5000 }).toContain('rocket');
  await drive(guest, { secs: 4, to: [12.5, 8.5], stop: true });
  secondMap['rocket (taken here)'] = await volley('rocket', 1);
  report.secondMap = secondMap;
  for (const [w, v] of Object.entries(secondMap)) {
    const r = v as { sent: number; rockets: number; done: number };
    if (r.rockets) expect.soft(r.done, `3. second map, ${w}: a rocket that hurts`).toBeGreaterThan(30);
    else expect.soft(r.done, `3. second map, ${w}: damage counted of ${r.sent}`).toBeGreaterThanOrEqual(r.sent * 0.97);
  }
  console.log(JSON.stringify(report));
  expect.soft(hostErrors).toEqual([]);
  expect.soft(guestErrors).toEqual([]);
  await ctx.close();
});

test('critic3 held-out 6: horde on a 150 ms line (jitter, 5% loss): an honest guest fights, dies, is revived at the end of the wave and fires straight away', async ({
  page,
  browser,
}) => {
  test.setTimeout(360_000);
  const hostErrors = collectErrors(page);
  await page.addInitScript(hostInit);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Horde 3', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 16 }); // inside x 5..24, y 5..16
    sfm.placePlayerStart(6, 10, 0);
    // The host's way to end a wave: a lava pit in a corner, each enemy left put into it.
    const pit: { x: number; y: number }[] = [];
    for (let x = 21; x <= 24; x++) for (let y = 13; y <= 16; y++) pit.push({ x, y });
    sfm.setHazard(pit, 'lava');
    for (const [x, y] of [
      [23, 6],
      [23, 9],
      [20, 7],
    ])
      sfm.placeThing(x, y, 'horde_spawn');
    sfm.placeThing(8, 10, 'weapon_rifle');
    sfm.setGameSettings({
      // TDY: new horde games have "down, not out" (revive) on: team mates can revive a downed player; this test is about coming back at the end of the wave, so it turns that off.
      multiplayer: { enabled: true, internet: false, horde: { waves: 20, firstWave: 30, breakTime: 3, bossEvery: 0, enemies: ['zombie'], revive: false } },
      // Tough zombies, so few die under the guest's fire (damage on a body is lost to lag, not refused).
      enemies: { zombie: { damage: 0, health: 1000 } },
      hazards: { lava: 200 },
      player: { startAmmo: { bullets: 300, shells: 0, rockets: 0, heavy: 0, grenades: 0, cells: 0, arrows: 0, bolts: 0 } },
    });
  });
  await openMultiplayer(page, 'Hosty', 'horde');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-horde').click();
  const { ctx, guest } = await connectGuest(page, browser, driverInit);
  const guestErrors = collectErrors(guest);
  await startOnline(page, guest);
  const me = (await match(guest)).me;
  await page.evaluate(() => window.sfm.play.teleport(5.5, 5.5));
  await drive(guest, { secs: 4, to: [8.5, 10.5], stop: true });
  await expect.poll(async () => (await st(guest)).owned, { timeout: 5000 }).toContain('rifle');
  await setNet(guest, { lag: 150, jitter: 40, loss: 0.05 });
  const report: Record<string, unknown> = {};
  /** Host: tally of health the enemies lose (a body: what it had left, or below 0 if the game keeps that), for `secs`. */
  const tally = (secs: number) =>
    page.evaluate(async (secs) => {
      const p = window.sfm.play;
      const hp = new Map<string, number>();
      let lost = 0;
      const t0 = performance.now();
      while (performance.now() - t0 < secs * 1000) {
        await new Promise((r) => requestAnimationFrame(r));
        for (const e of p.state()!.enemies) {
          const was = hp.get(e.id);
          const now = e.mode === 'dead' ? Math.min(0, e.health) : e.health;
          if (was !== undefined && now < was) lost += was - now;
          hp.set(e.id, now);
        }
      }
      return lost;
    }, secs);
  const fight = (secs: number) => drive(guest, { secs, fire: true, aim: 'enemy', strafe: 0.7, weapon: 'rifle' });
  const hostTook = async () => page.evaluate(() => (window as unknown as { __got: Record<string, number> }).__got.hitSum ?? 0);

  // 1. Fight for 15 s.
  const a0 = await hostTook();
  const s0 = await sentCounts(guest);
  const [lost1] = await Promise.all([tally(16.5), fight(15)]);
  const s1 = await sentCounts(guest);
  const arrived1 = (await hostTook()) - a0;
  report.fight = {
    sent: (s1.hitSum ?? 0) - (s0.hitSum ?? 0),
    arrived: arrived1,
    enemiesLost: lost1,
    notCountedPct: Math.round((1000 * (arrived1 - lost1)) / Math.max(1, arrived1)) / 10,
  };

  // 2. The guest dies; the host ends the wave; the guest is revived and fires at once.
  await guest.evaluate(() => window.sfm.play.damage(1000));
  await drive(guest, { secs: 1 });
  const waveBefore = (await match(page)).status!.wave;
  // Every enemy of the wave (those still coming too) into the lava, until the wave is over.
  for (let i = 0; i < 60 && (await match(page)).status!.wave === waveBefore && (await match(page)).status!.phase !== 'break'; i++) {
    await page.evaluate(() => {
      const p = window.sfm.play;
      p.setCondition(200, 200);
      for (const e of p.state()!.enemies) if (e.mode !== 'dead') p.moveEnemy(e.id, 22.5, 14.5);
    });
    await page.waitForTimeout(500);
  }
  const tRevive = Date.now();
  // The guest's game runs (held and stepped by drive) until the host's revive comes.
  for (let i = 0; i < 20 && (await st(guest)).dead; i++) await drive(guest, { secs: 0.5 });
  const revivedAfter = Date.now() - tRevive;
  expect((await st(guest)).dead, '2. the guest was revived').toBe(false);
  const hostSeesAlive = Date.now();
  await expect.poll(async () => (await match(page)).fighters.find((f) => f.slot === me)!.dead, { timeout: 5000 }).toBe(false);
  const aliveOnHostMs = Date.now() - hostSeesAlive;
  const a2 = await hostTook();
  const s2 = await sentCounts(guest);
  const [lost2] = await Promise.all([tally(13.5), fight(12)]);
  const s3 = await sentCounts(guest);
  const arrived2 = (await hostTook()) - a2;
  report.afterRevive = {
    waveBefore,
    waveAfter: (await match(page)).status!.wave,
    revivedAfter,
    aliveOnHostMs,
    sent: (s3.hitSum ?? 0) - (s2.hitSum ?? 0),
    arrived: arrived2,
    enemiesLost: lost2,
    notCountedPct: Math.round((1000 * (arrived2 - lost2)) / Math.max(1, arrived2)) / 10,
  };
  const line = (await match(page)).status!.scores.find((l) => l.slot === me)!;
  report.guestKills = line.kills;
  console.log(JSON.stringify(report));
  expect.soft((report.fight as { notCountedPct: number }).notCountedPct, '1. % of honest damage not counted (some is overkill on bodies)').toBeLessThan(10);
  expect.soft((report.afterRevive as { sent: number }).sent, '2. the guest hit after its revive').toBeGreaterThan(50);
  expect.soft((report.afterRevive as { notCountedPct: number }).notCountedPct, '2. after the revive: % not counted').toBeLessThan(10);
  expect.soft(hostErrors).toEqual([]);
  expect.soft(guestErrors).toEqual([]);
  await ctx.close();
});

/**
 * In the guest page: a second connection to the host made by hand (another player, as a changed copy of the game
 * would join): answers the invite, says hello, says it has the game, and then sends what the test tells it.
 */
// TDY: the flooding player speaks the game's current protocol (NET_PROTOCOL): a copy on an older one is refused on purpose.
const rawJoin = async ([invite, proto]: [string, number]): Promise<string> => {
  type B = { pc: RTCPeerConnection; rel: RTCDataChannel; slot: number; started: boolean; got: number };
  const w = window as unknown as GW & { __b: B };
  const unb64 = (t: string) => {
    const s = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  };
  const b64 = (bytes: Uint8Array) => {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const m = invite.replace(/\s+/g, '').match(/^SFM1-I-([A-Za-z0-9_-]+)$/)!;
  const packed = JSON.parse(new TextDecoder().decode(unb64(m[1]))) as { u: string; p: string; f: string; s: 'a' | 'c' | 'p'; c: [string, string, number][] };
  const fp = [...unb64(packed.f)].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':');
  const back = { a: 'actpass', c: 'active', p: 'passive' } as const;
  const offer = [
    'v=0',
    `o=- ${Math.floor(Math.random() * 1e15)} 2 IN IP4 127.0.0.1`,
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    ...packed.c.map(([, addr, port], i) => `a=candidate:${i + 1} 1 udp ${2122260223 - i} ${addr} ${port} typ host`),
    'a=end-of-candidates',
    `a=ice-ufrag:${packed.u}`,
    `a=ice-pwd:${packed.p}`,
    `a=fingerprint:sha-256 ${fp}`,
    `a=setup:${back[packed.s] ?? 'actpass'}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
  ].join('\r\n');
  const pc = new RTCPeerConnection({ iceServers: [] });
  const rel = w.__cdc.call(pc, 'sure', { negotiated: true, id: 0, ordered: true });
  w.__cdc.call(pc, 'quick', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
  await pc.setRemoteDescription({ type: 'offer', sdp: offer + '\r\n' });
  await pc.setLocalDescription(await pc.createAnswer());
  await new Promise<void>((done) => {
    if (pc.iceGatheringState === 'complete') return done();
    pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && done());
    setTimeout(done, 2500);
  });
  const local = pc.localDescription!.sdp;
  const line = (name: string) => local.match(new RegExp(`^a=${name}:(.*)$`, 'm'))?.[1]?.trim() ?? '';
  const fpBytes = new Uint8Array(
    line('fingerprint')
      .split(' ')[1]
      .split(':')
      .map((h) => parseInt(h, 16)),
  );
  const setup = { actpass: 'a', active: 'c', passive: 'p' }[line('setup') || 'actpass'] ?? 'a';
  const cands: [string, string, number][] = [];
  for (const mm of local.matchAll(/^a=candidate:(.*)$/gm)) {
    const ww = mm[1].trim().split(/\s+/);
    if (ww[1] !== '1' || ww[2].toLowerCase() !== 'udp' || ww[7] !== 'host') continue;
    if (!cands.some((x) => x[1] === ww[4] && x[2] === Number(ww[5]))) cands.push(['h', ww[4], Number(ww[5])]);
  }
  const reply = `SFM1-R-${b64(new TextEncoder().encode(JSON.stringify({ u: line('ice-ufrag'), p: line('ice-pwd'), f: b64(fpBytes), s: setup, c: cands.slice(0, 8) })))}`;
  w.__b = { pc, rel, slot: -1, started: false, got: 0 };
  rel.onopen = () => rel.send(JSON.stringify({ t: 'hello', name: 'Flooder', proto, hash: 'not-the-same' }));
  rel.onmessage = (e) => {
    if (typeof e.data !== 'string') return;
    const msg = JSON.parse(e.data);
    w.__b.got++;
    if (msg.t === 'welcome') {
      w.__b.slot = msg.slot;
      rel.send(JSON.stringify({ t: 'have' }));
    }
    if (msg.t === 'start') w.__b.started = true;
  };
  return reply;
};

test('critic3 held-out 7: (critic 2 held-out 2 with the second player on protocol 3) MP-29: while one guest floods held events, another guest still gets the item it walked to, and the host keeps drawing', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const hostErrors = collectErrors(page);
  await page.addInitScript(hostInit);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Held per guest', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 }); // inside x 5..24, y 5..16
    sfm.placePlayerStart(6, 10, 0);
    sfm.placeThing(6, 12, 'start_coop', { angle: 0 });
    sfm.placeThing(6, 8, 'start_coop', { angle: 0 });
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
    return {
      armorA: sfm.placeThing(23, 15, 'pickup_armor')!,
      far: Array.from({ length: 6 }, (_, i) => sfm.placeThing(10 + i * 2, 5, 'pickup_health')!),
    };
  });
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  const { ctx, guest } = await connectGuest(page, browser);
  const guestErrors = collectErrors(guest);
  // A second player, joined by hand from the same page (two browser pages in all).
  await page.getByTestId('mp-invite').click();
  await expect.poll(() => page.getByTestId('mp-invite-code').inputValue(), { timeout: 15_000 }).toMatch(/^SFM1-I-/);
  const invite2 = await page.getByTestId('mp-invite-code').inputValue();
  const reply2 = await guest.evaluate(rawJoin, [invite2, NET_PROTOCOL] as [string, number]);
  await page.getByTestId('mp-reply-input').fill(reply2);
  await page.getByTestId('mp-connect').click();
  await expect.poll(() => guest.evaluate(() => (window as unknown as { __b: { slot: number } }).__b.slot), { timeout: 30_000 }).toBeGreaterThan(0);
  await startOnline(page, guest);
  await expect.poll(() => guest.evaluate(() => (window as unknown as { __b: { started: boolean } }).__b.started), { timeout: 15_000 }).toBe(true);
  const slotB = await guest.evaluate(() => (window as unknown as { __b: { slot: number } }).__b.slot);
  console.log(`players on the host: ${JSON.stringify((await match(page)).fighters.map((f) => [f.slot, f.name]))}; B is slot ${slotB}`);
  expect((await match(page)).fighters.length).toBe(3);

  // B floods "take" for far items (each one waits for B to get there: B never moves) and keeps it up.
  const floodB = () =>
    guest.evaluate((far) => {
      const rel = (window as unknown as { __b: { rel: RTCDataChannel } }).__b.rel;
      for (let i = 0; i < 2000; i++) rel.send(JSON.stringify({ t: 'ev', ev: { k: 'take', id: far[i % far.length] } }));
    }, ids.far);
  await floodB();
  await page.waitForTimeout(300);
  await gapReset(page);
  // A (the real guest) goes 9 cells to the armour at once. (Protocol 3: the host's idea of a guest moves no faster than
  // a run, so 17 cells, as critic 2 had it, take ~1.8 s to believe, longer than A's game waits before it asks again.)
  // From 9 cells the host's idea of it needs ~0.8 s to get there, so A's "take" waits (held). If it were dropped
  // instead, A's game asks again only 1.5 s later.
  await guest.evaluate(() => window.sfm.play.teleport(14.5, 15.5));
  for (let i = 0; i < 25; i++) {
    await guest.evaluate(() => window.sfm.play.simulate({}, 0.1));
    await page.waitForTimeout(100);
  }
  await floodB();
  const t0 = Date.now();
  await guest.evaluate(() => window.sfm.play.teleport(23.5, 15.5));
  let got = false;
  while (Date.now() - t0 < 6000 && !(got = (await st(guest)).armor > 0)) {
    await floodB();
    await page.waitForTimeout(50);
  }
  const took = Date.now() - t0;
  const g = await gap(page);
  const hostPk = (await st(page)).pickups.filter((p) => p.type === 'pickup_health' && p.taken).length;
  console.log(
    `A got the armour: ${got} after ${took} ms; host frame gap ${g} ms; far items B "took": ${hostPk}; A sent ${JSON.stringify(await guest.evaluate(() => (window as unknown as GW).__sent))}`,
  );
  expect(got, 'guest A: the armour it walked to, while guest B floods held events').toBe(true);
  // Held, not dropped: a dropped "take" is asked again only 1.5 s later, so A would have sent two.
  expect(await guest.evaluate(() => (window as unknown as GW).__sent.take ?? 0), 'guest A: "take" messages it needed').toBe(1);
  expect(took, 'guest A: ms until the armour came').toBeLessThan(3000);
  expect.soft(hostPk, 'far items given to B, who never moved').toBe(0);
  expect.soft(g, 'host frame gap (ms) during the flood').toBeLessThan(200);
  expect.soft(hostErrors).toEqual([]);
  expect.soft(guestErrors).toEqual([]);
  await ctx.close();
});

test('critic3 held-out 8: co-op on a 150 ms line: an honest guest who slips through a lever door just as the host closes it is believed on the far side', async ({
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
    await sfm.newProject('Closing door', 'empty');
    sfm.createRoom(4, 4, 12, 10); // A: inside x 5..14, y 5..12
    sfm.createRoom(15, 4, 12, 10); // B: inside x 16..25; the wall x 15 between
    sfm.placeDoor(15, 8, { remote: true });
    const lever = sfm.placeThing(8, 5, 'switch', { angle: 270 })!;
    sfm.linkSwitch(lever, 15, 8);
    sfm.placePlayerStart(6, 10, 0);
    sfm.placeThing(6, 12, 'start_coop', { angle: 0 });
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
    const armour = Array.from({ length: 6 }, (_, i) => sfm.placeThing(19 + (i % 3) * 2, 6 + Math.floor(i / 3) * 5, 'pickup_armor')!);
    return { lever, armour, errors: sfm.problems().filter((p) => p.severity === 'error') };
  });
  expect(ids.errors).toEqual([]);
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-mission').click();
  const { ctx, guest } = await connectGuest(page, browser, driverInit);
  const guestErrors = collectErrors(guest);
  await startOnline(page, guest);
  const me = (await match(guest)).me;
  await setNet(guest, { lag: 150, jitter: 40, loss: 0.05 });
  const lever = (on: boolean) =>
    page.evaluate((on) => {
      const p = window.sfm.play;
      p.teleport(8.5, 5.6);
      p.face(270);
      if (p.state()!.switches[0].on !== on) p.use(0.05);
      return p.state()!.switches[0].on;
    }, on);
  const tries: Record<string, unknown>[] = [];
  const spots = [
    [19.5, 6.5],
    [21.5, 6.5],
    [23.5, 6.5],
    [19.5, 11.5],
    [21.5, 11.5],
    [23.5, 11.5],
  ];
  // Each try: the door open, the guest walks from A through it into B and on to an armour; the host pulls the lever
  // off when the guest (on its own screen) is `at` cells from the door's middle.
  for (const [i, at] of [0.8, 0.7, 0.6, 0.5, 0.4, 0.2].entries()) {
    expect(await lever(true)).toBe(true);
    await guest.evaluate(() => window.sfm.play.setCondition(100, 0));
    await page.waitForTimeout(1500);
    await drive(guest, { secs: 6, to: [12.5, 8.5], stop: true, run: true });
    await drive(guest, { secs: 0.5, aim: 0 });
    await page.waitForTimeout(800);
    const walk = drive(guest, { secs: 6, to: [spots[i][0], 8.5], stop: true });
    let pulled = false;
    for (let k = 0; k < 400 && !pulled; k++) {
      const g = await st(guest);
      if (g.x >= 15.5 - at) {
        await lever(false);
        pulled = true;
      }
    }
    await walk;
    const g = await st(guest);
    const through = g.x > 16;
    if (through) await drive(guest, { secs: 4, to: spots[i] as [number, number], stop: true });
    await page.waitForTimeout(2500);
    const f = (await match(page)).fighters.find((x) => x.slot === me)!;
    const got = (await st(guest)).armor > 0;
    const door = +(await page.evaluate(() => window.sfm.play.state()!.doors[0].open)).toFixed(2);
    tries.push({ at, guestThrough: through, guestX: +g.x.toFixed(2), hostDrawsX: +f.x.toFixed(2), armour: got, doorOpenOnHost: door });
    // Back to A for the next try (through the door, opened again).
    if (through) {
      expect(await lever(true)).toBe(true);
      await page.waitForTimeout(1500);
      await drive(guest, { secs: 8, to: [17.5, 8.5], stop: true, run: true });
      await drive(guest, { secs: 6, to: [12.5, 8.5], stop: true, run: true });
      await guest.evaluate(() => window.sfm.play.setCondition(100, 0));
    }
  }
  console.log(JSON.stringify(tries));
  for (const t of tries)
    if (t.guestThrough) {
      expect.soft(t.hostDrawsX as number, `lever pulled ${t.at} cells before the guest reached the door: the host draws it in B`).toBeGreaterThan(15.5);
      expect.soft(t.armour, `lever pulled ${t.at} cells before: the guest got the armour it walked to in B`).toBe(true);
    }
  expect.soft(hostErrors).toEqual([]);
  expect.soft(guestErrors).toEqual([]);
  await ctx.close();
});

test('critic3 held-out 9: deathmatch on a map with four start markers in the first room: no player starts (or comes back) in the closed room behind a lever door, and the host follows the guest round the first room', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const hostErrors = collectErrors(page);
  await page.addInitScript(hostInit);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  // Critic 1's held-out 1 map: room A with four deathmatch starts, room B behind a door only a lever in A opens.
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('First room', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 }); // A: inside x 5..24, y 5..16
    sfm.createRoom(25, 4, 8, 14, { roomHeight: 32 }); // B: inside x 26..32, behind the lever door
    sfm.placePlayerStart(20, 14, 0);
    // TDY: new games protect a player for 2 s after (re)spawning; this test hurts players at once, so it turns that off.
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false, deathmatch: { fragLimit: 0, timeLimit: 0, spawnProtection: 0 } } });
    for (const [x, y] of [
      [6, 6],
      [6, 15],
      [10, 6],
      [10, 15],
    ])
      sfm.placeThing(x, y, 'start_dm', { angle: 0 });
    const lever = sfm.placeThing(8, 5, 'switch', { angle: 270 })!;
    sfm.placeDoor(25, 7, { remote: true });
    sfm.linkSwitch(lever, 25, 7);
  });
  await openMultiplayer(page, 'Hosty', 'deathmatch');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-deathmatch').click();
  const { ctx, guest } = await connectGuest(page, browser, driverInit);
  const guestErrors = collectErrors(guest);
  await startOnline(page, guest);
  const me = (await match(guest)).me;
  const onHost = async () => {
    const f = (await match(page)).fighters.find((f) => f.slot === me)!;
    return [+f.x.toFixed(2), +f.y.toFixed(2)];
  };
  const own = async () => {
    const s = await st(guest);
    return [+s.x.toFixed(2), +s.y.toFixed(2)];
  };
  const starts: number[][] = [await own()];
  const hostStart = await st(page);
  // The guest dies and comes back four times (the host stays at its own start).
  for (let i = 0; i < 4; i++) {
    await guest.evaluate(() => window.sfm.play.damage(1000));
    await expect.poll(async () => (await st(guest)).dead, { timeout: 5000 }).toBe(true);
    await page.waitForTimeout(1600);
    await guest.evaluate(() => window.sfm.play.respawn());
    await expect.poll(async () => (await st(guest)).dead, { timeout: 15_000 }).toBe(false);
    await page.waitForTimeout(500);
    starts.push(await own());
  }
  const inB = starts.filter(([x]) => x > 25);
  console.log(
    `host started at ${hostStart.x.toFixed(1)}, ${hostStart.y.toFixed(1)}; the guest started and came back at ${JSON.stringify(starts)}; in the closed room: ${inB.length}`,
  );
  expect.soft(inB, 'guest starts in the closed room B (it cannot leave: the lever is in A)').toEqual([]);

  // In room A, the host follows the guest's own moves. (The host opens the lever door first, so a guest in B is
  // believed when it comes out.)
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(8.5, 5.6);
    p.face(270);
    p.use(0.05);
    p.teleport(20.5, 14.5);
  });
  await page.waitForTimeout(1500);
  await guestTo(guest, 12.5, 10.5, 4000);
  const log: string[] = [];
  let near = false;
  if ((await own())[0] === 12.5) {
    await drive(guest, { secs: 3, to: [8.5, 6.5], stop: true });
    for (let i = 0; i < 12 && !near; i++) {
      await page.waitForTimeout(250);
      const h = await onHost();
      log.push(`${i * 250} ms: host draws ${JSON.stringify(h)}`);
      near = Math.hypot(h[0] - 8.5, h[1] - 6.5) < 0.3;
    }
  } else log.push('the guest could not be put in room A');
  console.log(log.join(' | '));
  expect.soft(near, 'the host draws the guest where it walked in room A').toBe(true);
  expect.soft(hostErrors).toEqual([]);
  expect.soft(guestErrors).toEqual([]);
  await ctx.close();
});
