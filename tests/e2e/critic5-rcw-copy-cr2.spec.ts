/**
 * Second critic's held-out tests for WPN-6, WPN-11, WPN-14, WPN-15, RND-1, RND-10 and RND-11.
 * The builders never saw these. Each test states what should happen; a failure is a bug.
 * Screenshots go to .agents/critic2-cr/shots.
 */
import { mkdirSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors, markMapsFor, titleButton, type MpMode } from './helpers';

test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

const SHOTS = '.agents/critic5-rcw/shots/cr2copy';
mkdirSync(SHOTS, { recursive: true });
const AMMO = { bullets: 900, shells: 900, rockets: 900, grenades: 900, cells: 900, arrows: 900, bolts: 900 };

async function start(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

/**
 * In the page: shoot weapon `w` from (px, py) on `floor` at the point (tx, ty, tz) (tz in height steps above the
 * map's 0) and return the damage done to enemy `id` after `wait` seconds. `setup` puts everything back first.
 */
const SHOOT = `
window.__shoot = (w, px, py, floor, tx, ty, tz, id, wait, setup) => {
  const p = window.sfm.play;
  if (p.state().weapon !== w) { p.give(w); p.simulate({ weapon: w }, 0.6); }
  p.simulate({}, 2.6);
  if (setup) setup();
  p.setCondition(200, 200);
  p.teleport(px, py, floor);
  const s = p.state();
  const eye = s.z + 5;
  const flat = Math.hypot(tx - px, ty - py);
  const yaw = (Math.atan2(ty - py, tx - px) * 180) / Math.PI;
  const pitch = Math.atan2((tz - eye) / 8, flat);
  p.face((yaw + 360) % 360, pitch);
  const hp = () => p.state().enemies.find((e) => e.id === id).health;
  const before = hp();
  const shots = p.state().shots;
  if (['shortbow', 'longbow'].includes(w)) p.drawAndRelease(0.8); else p.fire(1 / 60);
  p.simulate({}, wait);
  const st = p.state();
  for (const k of ['bullets','shells','rockets','grenades','cells','arrows','bolts']) p.setReserve(k, 300);
  return { dmg: before - hp(), fired: st.shots - shots };
};`;

// ------------------------------------------------------------------ WPN-14

test('CR2-1 (WPN-14): through a floor 1 step thick, no flying shot or blast (plasma, arrow, bolt, rocket, grenade) from either side hurts the enemy on the other', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (AMMO) => {
    const sfm = window.sfm;
    await sfm.newProject('Thin floor 2', 'empty');
    // Ground floor 9 steps high; the floor above is at 10: one step of floor between.
    sfm.createRoom(4, 4, 20, 12, { roomHeight: 9 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(12, 8, 'enemy_demon', { angle: 180, props: { ambush: true } });
    sfm.addFloor('top');
    sfm.createRoom(4, 4, 20, 12, { roomHeight: 12 });
    sfm.placeThing(12, 10, 'enemy_soldier', { angle: 180, props: { ambush: true } });
    sfm.switchFloor(0);
    sfm.setGameSettings({
      player: { startAmmo: AMMO },
      enemies: { soldier: { health: 9000, speed: 0, damage: 0 }, demon: { health: 9000, speed: 0, damage: 0 } },
      weapons: { shortbow: { archery: { drop: 0, spread: 0 } }, crossbow: { archery: { drop: 0, spread: 0 } } },
    } as never);
  }, AMMO);
  await start(page);
  await page.evaluate(SHOOT);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    const shoot = (window as unknown as { __shoot: (...a: unknown[]) => { dmg: number; fired: number } }).__shoot;
    const en = p.state()!.enemies;
    const up = en.find((e) => e.type === 'soldier')!;
    const down = en.find((e) => e.type === 'demon')!;
    const out: Record<string, { dmg: number; fired: number }> = {};
    const control: Record<string, { dmg: number; fired: number }> = {};
    const park = (upAt: [number, number], downAt: [number, number]) => () => {
      p.moveEnemy(up.id, upAt[0], upAt[1], 1);
      p.moveEnemy(down.id, downAt[0], downAt[1], 0);
    };
    for (const w of ['plasma', 'shortbow', 'crossbow', 'rocket', 'grenade']) {
      const wait = w === 'grenade' ? 2.8 : 1;
      // From below: at the ceiling (9) straight under the soldier upstairs, from 1.5 and 4 cells away; and skimming under it.
      for (const d of [1.5, 4]) {
        const set = park([12.5, 10.5], [20.5, 14.5]);
        out[`up ${w} ${d}`] = shoot(w, 12.5 - d, 10.5, 0, 12.5, 10.5, 8.9, up.id, wait, set);
      }
      out[`up skimming ${w}`] = shoot(w, 7.5, 10.5, 0, 17.5, 10.5, 8.85, up.id, wait, park([12.5, 10.5], [20.5, 14.5]));
      // From above: at the floor (10) straight over the demon downstairs, from 1.5 and 4 cells away.
      for (const d of [1.5, 4]) {
        const set = park([20.5, 14.5], [12.5, 8.5]);
        out[`down ${w} ${d}`] = shoot(w, 12.5 - d, 8.5, 1, 12.5, 8.5, 10.05, down.id, wait, set);
      }
      // Control: the same weapon at the demon's middle, in the same room: it hits.
      control[w] = shoot(w, 8.5, 8.5, 0, 12.5, 8.5, w === 'grenade' ? 0 : 4, down.id, wait, park([20.5, 14.5], [12.5, 8.5]));
    }
    return { out, control, upZ: up.z, downZ: down.z };
  });
  console.log('CR2-1 thin floor', JSON.stringify(r));
  expect(r.upZ).toBe(10);
  for (const [what, v] of Object.entries(r.control)) expect.soft(v.dmg, `control ${what}`).toBeGreaterThan(0);
  for (const [what, v] of Object.entries(r.out)) {
    expect.soft(v.fired, `${what}: fired`).toBeGreaterThan(0);
    expect.soft(v.dmg, what).toBe(0);
  }
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ WPN-6

test('CR2-2 (WPN-6): flying shots hit short enemies far off and from the stairs above, a boss and a soldier up the stairs', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (AMMO) => {
    const sfm = window.sfm;
    await sfm.newProject('Short targets', 'empty');
    sfm.createRoom(2, 2, 30, 16, { roomHeight: 40 });
    sfm.placePlayerStart(4, 10, 0);
    // Stairs going up east along y = 4..5 from x 6 (1 step each, 8 steps), then a landing at 8.
    sfm.createStairs({ x: 6, y: 4 }, { x: 13, y: 4 }, { stepHeight: 1, width: 2 });
    sfm.setGameSettings({
      player: { startAmmo: AMMO },
      // Arrows and bolts fly straight (no drop, no wander), so only the hit itself is judged.
      weapons: { shortbow: { archery: { drop: 0, spread: 0 } }, crossbow: { archery: { drop: 0, spread: 0 } } },
      enemies: {
        skitter: { health: 9000, speed: 0, damage: 0 },
        hound: { health: 9000, speed: 0, damage: 0 },
        boss: { health: 10000, speed: 0, damage: 0 },
        soldier: { health: 9000, speed: 0, damage: 0 },
      },
    } as never);
    sfm.placeThing(20, 12, 'enemy_skitter', { angle: 180, props: { ambush: true } });
    sfm.placeThing(20, 14, 'enemy_hound', { angle: 180, props: { ambush: true } });
    sfm.placeThing(26, 8, 'enemy_boss', { angle: 180, props: { ambush: true } });
    sfm.placeThing(11, 4, 'enemy_soldier', { angle: 180, props: { ambush: true } });
  }, AMMO);
  await start(page);
  await page.evaluate(SHOOT);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    const shoot = (window as unknown as { __shoot: (...a: unknown[]) => { dmg: number; fired: number } }).__shoot;
    const en = p.state()!.enemies;
    const by = (t: string) => en.find((e) => e.type === t)!;
    const home: Record<string, [number, number, number]> = {};
    for (const e of en) home[e.id] = [e.x, e.y, e.z];
    const park = () => {
      for (const e of en) p.moveEnemy(e.id, home[e.id][0], home[e.id][1], 0);
    };
    const out: Record<string, { dmg: number; fired: number }> = {};
    const H: Record<string, number> = { skitter: 3, hound: 3.6, boss: 13, soldier: 6.4 };
    for (const w of ['plasma', 'crossbow', 'shortbow', 'rocket']) {
      for (const t of ['skitter', 'hound']) {
        const e = by(t);
        // Level, from 12 cells away (eye height, no aiming down).
        out[`${t} ${w} level 12 cells`] = shoot(w, e.x - 12, e.y, 0, e.x, e.y, 5, e.id, 2, park);
        // Aimed at its middle, from 12 cells away.
        out[`${t} ${w} aimed 12 cells`] = shoot(w, e.x - 12, e.y, 0, e.x, e.y, e.z + H[t] / 2, e.id, 2, park);
      }
      // A skitter at the foot of the stairs, shot from the top step, aimed at its middle.
      const sk = by('skitter');
      const setSk = () => {
        park();
        p.moveEnemy(sk.id, 5.5, 6.5, 0);
      };
      out[`skitter from the stairs ${w}`] = shoot(w, 13.5, 4.5, 0, 5.5, 6.5, 1.5, sk.id, 2, setSk);
      // The boss, aimed at its middle and level, from 7 cells.
      const b = by('boss');
      out[`boss ${w} aimed`] = shoot(w, b.x - 7, b.y, 0, b.x, b.y, b.z + 6.5, b.id, 2, park);
      out[`boss ${w} level`] = shoot(w, b.x - 7, b.y, 0, b.x, b.y, 5, b.id, 2, park);
      // The soldier on the stairs, aimed at its middle from the floor below.
      const so = by('soldier');
      out[`soldier on the stairs ${w}`] = shoot(w, 4.5, 4.5, 0, so.x, so.y, so.z + 3.2, so.id, 2, park);
    }
    return { out, soldierZ: by('soldier').z };
  });
  console.log('CR2-2 targets', JSON.stringify(r));
  expect(r.soldierZ).toBeGreaterThan(2);
  for (const [what, v] of Object.entries(r.out)) {
    expect.soft(v.fired, `${what}: fired`).toBeGreaterThan(0);
    expect.soft(v.dmg, what).toBeGreaterThan(0);
  }
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ WPN-15

test('CR2-3 (WPN-15): switching back and forth never makes a weapon fire sooner; one switch to a rested weapon fires as soon as it is up', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (AMMO) => {
    const sfm = window.sfm;
    await sfm.newProject('Switching', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.setGameSettings({ player: { startAmmo: AMMO } } as never);
  }, AMMO);
  await start(page);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    p.give('shotgun');
    p.give('rocket');
    p.face(180, 0.3);
    let t = 0;
    const shots: { w: string; t: number }[] = [];
    const step = (c: Record<string, unknown>) => {
      const before = p.state()!.shots;
      const s = p.simulate(c, 1 / 60);
      t += 1 / 60;
      if (s.shots > before) shots.push({ w: s.weapon, t });
      return s;
    };
    const holdUntilShot = (w: string, max = 5) => {
      const n = shots.length;
      const t0 = t;
      while (t - t0 < max) {
        step({ fire: true });
        if (shots.length > n && shots.at(-1)!.w === w) return shots.at(-1)!.t;
      }
      return -1;
    };
    const rest = () => {
      p.simulate({}, 4);
      t += 4;
    };
    const out: Record<string, number> = {};

    // A: shotgun shot, then pistol-and-back five times, each turned round half way down; hold fire for the next shot.
    p.simulate({ weapon: 'shotgun' }, 0.6);
    rest();
    let a = holdUntilShot('shotgun');
    for (let i = 0; i < 5; i++) {
      step({ weapon: 'pistol' });
      for (let k = 0; k < 4; k++) step({});
      step({ weapon: 'shotgun' });
      for (let k = 0; k < 4; k++) step({});
    }
    out.reversed = holdUntilShot('shotgun') - a;

    // B: shotgun shot, switch fully to the pistol, fire it once, fully back: hold fire for the next shotgun shot.
    rest();
    a = holdUntilShot('shotgun');
    step({ weapon: 'pistol' });
    holdUntilShot('pistol', 1);
    step({ weapon: 'shotgun' });
    out.viaPistol = holdUntilShot('shotgun') - a;

    // C: the same with fire held all the time (the switch done while holding fire).
    rest();
    a = holdUntilShot('shotgun');
    step({ weapon: 'pistol', fire: true });
    for (let k = 0; k < 25; k++) step({ fire: true });
    step({ weapon: 'shotgun', fire: true });
    out.heldThrough = holdUntilShot('shotgun') - a;

    // D: rocket (1 shot/s, 1 round, 1.2 s reload): fire, switch away at once and back; the next rocket waits its full turn.
    p.simulate({ weapon: 'rocket' }, 0.6);
    t += 0.6;
    rest();
    a = holdUntilShot('rocket');
    step({ weapon: 'pistol' });
    for (let k = 0; k < 25; k++) step({});
    step({ weapon: 'rocket' });
    out.rocket = holdUntilShot('rocket') - a;
    // Its own rate with no switching, for comparison.
    rest();
    a = holdUntilShot('rocket');
    out.rocketPlain = holdUntilShot('rocket') - a;

    // E: one switch to a weapon that has rested (pistol, then shotgun): fire held, the first shot as soon as it is up.
    rest();
    let t0 = t;
    step({ weapon: 'pistol', fire: true });
    out.toPistol = holdUntilShot('pistol') - t0;
    rest();
    t0 = t;
    step({ weapon: 'shotgun', fire: true });
    out.toShotgun = holdUntilShot('shotgun') - t0;
    // F: right after a shotgun shot, the pistol (never fired) is ready as soon as it is up.
    rest();
    holdUntilShot('shotgun');
    t0 = t;
    step({ weapon: 'pistol', fire: true });
    out.pistolAfterShotgun = holdUntilShot('pistol') - t0;
    return out;
  });
  console.log('CR2-3 switching', JSON.stringify(r));
  const shotgunWait = 1 / 1.05;
  expect.soft(r.reversed, 'turned round half way, five times').toBeGreaterThanOrEqual(shotgunWait - 0.02);
  expect.soft(r.viaPistol, 'via a pistol shot').toBeGreaterThanOrEqual(shotgunWait - 0.02);
  expect.soft(r.heldThrough, 'fire held through the switches').toBeGreaterThanOrEqual(shotgunWait - 0.02);
  expect.soft(r.rocket, 'rocket switched away and back').toBeGreaterThanOrEqual(r.rocketPlain - 0.02);
  // A switch is 0.16 s down and 0.16 s up: the first shot comes within a tick or two of the weapon being up.
  expect.soft(r.toPistol).toBeLessThanOrEqual(0.36);
  expect.soft(r.toShotgun).toBeLessThanOrEqual(0.36);
  expect.soft(r.pistolAfterShotgun).toBeLessThanOrEqual(0.36);
  for (const v of [r.toPistol, r.toShotgun, r.pistolAfterShotgun]) expect.soft(v).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ WPN-11

async function openMultiplayer(page: Page, name: string, mode: MpMode = 'coop'): Promise<void> {
  // Spec 1 §6.1: the title screen offers a mode only when a map is for it.
  await markMapsFor(page, mode);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(titleButton(mode)).click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill(name);
}

async function connectGuest(page: Page, browser: Browser) {
  await page.getByTestId('mp-invite').click();
  const invite = await page.getByTestId('mp-invite-code').inputValue({ timeout: 15_000 });
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
  const guest = await ctx.newPage();
  const guestErrors = collectErrors(guest);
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
  return { ctx, guest, guestErrors };
}

/** The guest walks (a little at a time, so the host sees it) to (x, y). */
async function walkTo(guest: Page, x: number, y: number): Promise<void> {
  for (let i = 0; i < 80; i++) {
    const s = await guest.evaluate(() => window.sfm.play.state()!);
    const d = Math.hypot(x - s.x, y - s.y);
    if (d < 0.25) return;
    await guest.evaluate(
      ([x, y]) => {
        const s = window.sfm.play.state()!;
        window.sfm.play.face((Math.atan2(y - s.y, x - s.x) * 180) / Math.PI);
        window.sfm.play.simulate({ forward: 1 }, Math.min(0.05, Math.hypot(x - s.x, y - s.y) / 6));
      },
      [x, y] as const,
    );
    await guest.waitForTimeout(100);
  }
}

test('CR2-4 (WPN-11): a guest who picks up a plasma rifle, a crossbow and a rocket launcher and a damage power-up hits as hard at the host as it should', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const hostErrors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Boosted pickups', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 }); // inside x 5..24, y 5..16
    sfm.placePlayerStart(6, 6, 0);
    // Along y = 9, a little south of the start: the weapons and the damage power-up.
    sfm.placeThing(6, 9, 'weapon_plasma');
    sfm.placeThing(8, 9, 'weapon_crossbow');
    sfm.placeThing(10, 9, 'weapon_rocket');
    sfm.placeThing(12, 9, 'power_damage');
    sfm.placeThing(20, 14, 'enemy_zombie', { angle: 180, props: { ambush: true } });
    sfm.setGameSettings({
      multiplayer: { enabled: true, internet: false },
      powerups: { damage: { amount: 3, seconds: 120 } },
      weapons: { crossbow: { archery: { crit: 0, drop: 0, spread: 0, headshot: 1 } } },
      player: { startAmmo: { cells: 200, bolts: 50, rockets: 20 } },
      enemies: { zombie: { health: 10000, speed: 0, damage: 0 } },
    } as never);
  });
  await openMultiplayer(page, 'Hosty');
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  const { ctx, guest, guestErrors } = await connectGuest(page, browser);
  await expect(page.getByTestId('mp-start-online')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('mp-start-online').click();
  await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await guest.evaluate(() => window.sfm.play.match()))?.online, { timeout: 20_000 }).toBe('guest');
  await page.waitForTimeout(1000);
  // Walk over the three weapons, then the power-up.
  for (const [x, y] of [
    [6.5, 9.5],
    [8.5, 9.5],
    [10.5, 9.5],
    [12.5, 9.5],
  ] as const)
    await walkTo(guest, x, y);
  await expect
    .poll(async () => (await guest.evaluate(() => window.sfm.play.state()!.powers.map((p) => p.id))).join(','), { timeout: 15_000 })
    .toContain('damage');
  const owned = await guest.evaluate(() => window.sfm.play.state()!.owned ?? null);
  const zombie = async () => (await page.evaluate(() => window.sfm.play.state()!.enemies[0]))!;
  const z0 = await zombie();
  const out: Record<string, number> = {};
  for (const w of ['plasma', 'crossbow', 'rocket'] as const) {
    await guest.evaluate((w) => window.sfm.play.simulate({ weapon: w }, 0.6), w);
    await guest.waitForTimeout(800);
    const g = await guest.evaluate(() => window.sfm.play.state()!);
    // The zombie 4 cells straight east of the guest; the guest faces it, level.
    await page.evaluate(([id, x, y]) => window.sfm.play.moveEnemy(id as string, x as number, y as number), [z0.id, g.x + 4, g.y] as const);
    await guest.evaluate(() => window.sfm.play.face(0, 0));
    await page.waitForTimeout(600);
    const before = (await zombie()).health;
    await guest.evaluate(() => window.sfm.play.fire(1 / 60));
    await page.waitForTimeout(2000);
    out[w] = before - (await zombie()).health;
  }
  console.log('CR2-4 boosted guest at the host', JSON.stringify({ out, owned }));
  // Unboosted: plasma 16 (± 10%), crossbow bolt 40-ish, rocket 90 at most. Boosted x3.
  expect.soft(out.plasma, 'plasma').toBeGreaterThanOrEqual(40);
  expect.soft(out.crossbow, 'crossbow').toBeGreaterThan(0);
  expect.soft(out.rocket, 'rocket').toBeGreaterThan(90);
  expect(hostErrors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});

// ------------------------------------------------------------------ RND-1

/** Keep every WebGL2 context the page makes. */
const INSTRUMENT = () => {
  const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
  w.__gl = { ctx: [] };
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, opts?: unknown) {
    const c = (gc as (t: string, o?: unknown) => RenderingContext | null).call(this, type, opts);
    if (type === 'webgl2' && c && !w.__gl.ctx.includes(c as WebGL2RenderingContext)) w.__gl.ctx.push(c as WebGL2RenderingContext);
    return c;
  } as typeof gc;
};

interface Pic {
  mean: number;
  grid: number[];
  lost: boolean;
}

/** Draw one frame (time held) and read the whole screen back as a 32 x 20 grid of mean colours (r, g, b per cell). */
async function pic(page: Page): Promise<Pic> {
  return page.evaluate(() => {
    const gl = (window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } }).__gl.ctx.at(-1)!;
    window.sfm.play.simulate({}, 0);
    const W = gl.drawingBufferWidth;
    const H = gl.drawingBufferHeight;
    const px = new Uint8Array(W * H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const GW = 32;
    const GH = 20;
    const sums = new Array(GW * GH * 3).fill(0);
    const counts = new Array(GW * GH).fill(0);
    let sum = 0;
    let n = 0;
    for (let y = 0; y < H; y += 2)
      for (let x = 0; x < W; x += 2) {
        const i = (y * W + x) * 4;
        const k = Math.floor((y * GH) / H) * GW + Math.floor((x * GW) / W);
        for (let c = 0; c < 3; c++) sums[k * 3 + c] += px[i + c];
        counts[k]++;
        sum += px[i] + px[i + 1] + px[i + 2];
        n++;
      }
    return { mean: sum / n / 3, grid: sums.map((s, j) => s / Math.max(1, counts[Math.floor(j / 3)])), lost: gl.isContextLost() };
  });
}

/** The largest difference of any grid cell's colour between two pictures (0 … 255). */
const worst = (a: Pic, b: Pic) => Math.max(...a.grid.map((v, k) => Math.abs(v - b.grid[k])));

/** Lose the context, wait, give it back, wait for the game to make it again. */
async function reset(page: Page, waitMs = 300): Promise<boolean> {
  return page.evaluate(async (wait) => {
    const gl = (window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } }).__gl.ctx.at(-1)!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    const c = gl.canvas as HTMLCanvasElement;
    const back = new Promise<boolean>((r) => c.addEventListener('webglcontextrestored', () => r(true), { once: true }));
    ext.loseContext();
    await new Promise((r) => setTimeout(r, wait));
    ext.restoreContext();
    const ok = await Promise.race([back, new Promise<boolean>((r) => setTimeout(() => r(false), 4000))]);
    await new Promise((r) => setTimeout(r, 150));
    return ok;
  }, waitMs);
}

async function shotOf(page: Page, name: string): Promise<void> {
  await page.evaluate(() => window.sfm.play.simulate({}, 0));
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test('CR2-5 (RND-1): a graphics card reset in the pause menu, twice in a row, and after a restart gives back the same world, sprites and weapon', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.addInitScript(INSTRUMENT);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    localStorage.setItem('sfm.play.touch', 'off');
    const sfm = window.sfm;
    await sfm.newProject('Reset again', 'empty');
    sfm.createRoom(2, 2, 14, 12, { wall: 'wall_brick' });
    sfm.placePlayerStart(4, 7, 0);
    sfm.placeThing(10, 7, 'enemy_soldier', { angle: 180, props: { ambush: true } });
    sfm.placeThing(9, 5, 'decoration', { props: { art: 'deco_barrel' } });
    sfm.placeThing(9, 9, 'decoration', { props: { art: 'deco_plant' } });
    sfm.placeThing(12, 7, 'decoration', { props: { art: 'deco_lamp' } });
  });
  await start(page);
  await page.evaluate(() => window.sfm.play.face(0, 0));
  const before = await pic(page);
  await shotOf(page, 'rnd1-before');
  // Without the enemy and sprites the picture really is different (so the grid can see them).
  const out: Record<string, number> = {};

  // 1. In the pause menu.
  await page.getByTestId('play-pause').click();
  await expect(page.getByTestId('play-menu')).toBeVisible();
  expect(await reset(page)).toBe(true);
  await page.getByTestId('play-resume').click();
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const paused = await pic(page);
  await shotOf(page, 'rnd1-after-pause');
  out.pause = worst(before, paused);

  // 2. Twice in a row, at once.
  expect(await reset(page, 50)).toBe(true);
  expect(await reset(page, 50)).toBe(true);
  const twice = await pic(page);
  await shotOf(page, 'rnd1-after-twice');
  out.twice = worst(before, twice);

  // 3. A reset while lost for a long time (2 s).
  expect(await reset(page, 2000)).toBe(true);
  const long = await pic(page);
  out.long = worst(before, long);

  // 4. After a restart of the map, then a reset.
  await page.evaluate(() => {
    window.sfm.play.restart();
    window.sfm.play.holdTime(true);
    window.sfm.play.face(0, 0);
  });
  const restarted = await pic(page);
  expect(await reset(page)).toBe(true);
  const afterRestart = await pic(page);
  await shotOf(page, 'rnd1-after-restart');
  out.restart = worst(restarted, afterRestart);
  console.log('CR2-5 worst grid difference after each reset (0-255)', JSON.stringify(out), 'mean', before.mean, paused.mean, twice.mean);
  for (const [what, v] of Object.entries(out)) expect.soft(v, what).toBeLessThan(12);
  expect(await page.evaluate(() => window.sfm.play.gpu().lost)).toBe(false);
  await expect(page.getByTestId('play-gpu-reset')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('CR2-6 (RND-1): if the picture cannot be made again after a reset, the player is told so (not a silent black screen)', async ({ page }) => {
  await page.addInitScript(INSTRUMENT);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    localStorage.setItem('sfm.play.touch', 'off');
    await window.sfm.newProject('Reset fails', 'empty');
    window.sfm.createRoom(2, 2, 14, 12);
    window.sfm.placePlayerStart(4, 7, 0);
  });
  // The game runs on its own here (time not held), as a player would see it.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.waitForTimeout(500);
  const r = await page.evaluate(async () => {
    const gl = (window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } }).__gl.ctx.at(-1)!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    const c = gl.canvas as HTMLCanvasElement;
    const back = new Promise<boolean>((res) => c.addEventListener('webglcontextrestored', () => res(true), { once: true }));
    ext.loseContext();
    await new Promise((res) => setTimeout(res, 300));
    // The card comes back unable to build the game's shaders (a driver that fails after its reset).
    (gl as unknown as { getShaderParameter: () => boolean }).getShaderParameter = () => false;
    ext.restoreContext();
    const ok = await Promise.race([back, new Promise<boolean>((res) => setTimeout(() => res(false), 4000))]);
    await new Promise((res) => setTimeout(res, 1500));
    return { ok, lost: window.sfm.play.gpu().lost };
  });
  await page.screenshot({ path: `${SHOTS}/rnd1-restore-failed.png` });
  const said = await page.evaluate(() => {
    const view = document.querySelector('[data-testid=play-view]')!;
    return [...view.querySelectorAll('[role=status], [role=alert], .play-center')].map((e) => (e as HTMLElement).innerText).join(' | ');
  });
  console.log('CR2-6 failed restore', JSON.stringify({ ...r, said }));
  expect(r.ok).toBe(true);
  // The game knows it cannot draw (it waits) ...
  expect(r.lost).toBe(true);
  // ... and says so on the screen.
  expect(said).toMatch(/graphics|picture|reset|restart|reload/i);
});

// ------------------------------------------------------------------ RND-10

test('CR2-7 (RND-10): a lamp downstairs does not light upstairs when the floors touch (no slab) or have a 1-step slab; a big lamp does not light the next room', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.addInitScript(INSTRUMENT);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  /** Brightness upstairs looking down over the lamp, downstairs looking at it, and in the next room (B) at the shared wall. */
  const look = async () => {
    await start(page);
    const s = await page.evaluate(() => {
      const p = window.sfm.play;
      p.teleport(6.5, 8.5, 1);
      p.face(270, -0.9);
      p.simulate({}, 0);
      const up = p.sample().brightness;
      p.teleport(6.5, 8.5, 0);
      p.face(270, -0.4);
      p.simulate({}, 0);
      const down = p.sample().brightness;
      p.teleport(13.5, 6.5, 0);
      p.face(180, -0.1);
      p.simulate({}, 0);
      const next = p.sample().brightness;
      return { up, down, next };
    });
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('play-view')).toHaveCount(0);
    return s;
  };
  const results: Record<string, unknown> = {};
  for (const roomHeight of [10, 9]) {
    await page.evaluate(async (roomHeight) => {
      localStorage.setItem('sfm.play.touch', 'off');
      const sfm = window.sfm;
      await sfm.newProject(`Touching ${roomHeight}`, 'empty');
      sfm.setEnvironment({ ambientLight: 0 });
      // Room A (inside x 3..10) and, sharing its east wall at x 11, room B (inside x 12..17).
      sfm.createRoom(2, 2, 10, 10, { roomHeight });
      sfm.createRoom(11, 2, 8, 10, { roomHeight });
      sfm.selectRoom(6, 6);
      sfm.setLight(10);
      sfm.selectRoom(14, 6);
      sfm.setLight(10);
      sfm.placePlayerStart(4, 4, 0);
      sfm.addFloor('top');
      sfm.createRoom(2, 2, 10, 10);
      sfm.selectRoom(6, 6);
      sfm.setLight(10);
      sfm.switchFloor(0);
    }, roomHeight);
    const dark = await look();
    const size = await page.evaluate(() => {
      window.sfm.placeThing(6, 6, 'decoration', { props: { art: 'deco_work_light' } });
      return 1;
    });
    const lamp = await look();
    results[`room ${roomHeight}`] = { dark, lamp, size };
    expect.soft(lamp.down, `room ${roomHeight}: downstairs lit (control)`).toBeGreaterThan(dark.down + 0.03);
    expect.soft(lamp.up, `room ${roomHeight}: upstairs stays dark`).toBeLessThan(dark.up * 1.2 + 0.01);
  }
  // A work light made bigger (the Size field allows up to 4; its glow reaches 5 cells a size), well inside room A
  // (its picture, 2 cells wide at size 4, stays in room A): it lights its own room, and room B, behind the wall,
  // and the room upstairs stay dark. Size 2 is a lamp two walls tall in a room one wall high (cut by the ceiling).
  for (const size of [2, 4]) {
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Big lamp', 'empty');
      sfm.setEnvironment({ ambientLight: 0 });
      sfm.createRoom(2, 2, 10, 10);
      sfm.createRoom(11, 2, 8, 10);
      sfm.selectRoom(6, 6);
      sfm.setLight(10);
      sfm.selectRoom(14, 6);
      sfm.setLight(10);
      sfm.placePlayerStart(4, 4, 0);
      sfm.addFloor('top');
      sfm.createRoom(2, 2, 10, 10);
      sfm.selectRoom(6, 6);
      sfm.setLight(10);
      sfm.switchFloor(0);
    });
    const dark = await look();
    await page.evaluate((size) => window.sfm.placeThing(5, 9, 'decoration', { props: { art: 'deco_work_light', size } }), size);
    const lamp = await look();
    results[`size ${size}`] = { dark, lamp };
    expect.soft(lamp.down, `a size ${size} lamp: its own room is lit`).toBeGreaterThan(dark.down + 0.03);
    expect.soft(lamp.next, `a size ${size} lamp: the next room stays dark`).toBeLessThan(dark.next * 1.2 + 0.01);
    expect.soft(lamp.up, `a size ${size} lamp: upstairs stays dark`).toBeLessThan(dark.up * 1.2 + 0.01);
  }
  console.log('CR2-7 lamps', JSON.stringify(results));
});

// ------------------------------------------------------------------ RND-11

test('CR2-8 (RND-11): on a card whose WebGL itself says 256 layers, a busy map shows no checkerboard on any creature, standing or awake', async ({ page }) => {
  test.setTimeout(480_000);
  const errors = collectErrors(page);
  const missing: string[] = [];
  page.on('console', (m) => {
    if (/no picture called|checkerboard/.test(m.text())) missing.push(m.text());
  });
  await page.addInitScript(INSTRUMENT);
  // The card, not the game's test hook, says how many layers an array holds.
  await page.addInitScript(() => {
    const gp = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (this: WebGL2RenderingContext, p: number) {
      return p === this.MAX_ARRAY_TEXTURE_LAYERS ? 256 : gp.call(this, p);
    } as typeof gp;
  });
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const enemies = await page.evaluate(async () => {
    localStorage.setItem('sfm.play.touch', 'off');
    const sfm = window.sfm;
    await sfm.newProject('Busy 256', 'empty');
    sfm.createRoom(1, 1, 46, 46);
    sfm.placePlayerStart(24, 44, 270);
    const classic = ['soldier', 'zombie', 'demon', 'skitter', 'boss', 'alien', 'gunner', 'hound', 'bloater'];
    const lib = sfm
      .creatures()
      .filter((c) => c.group !== 'people' && !classic.includes(c.id))
      .sort((a, b) => b.size - a.size)
      .slice(0, 25);
    const list = [...classic.map((id) => ({ id, type: `enemy_${id}` })), ...lib.map((c) => ({ id: c.id, type: c.type as string }))].map((e, i) => ({
      ...e,
      x: 3 + (i % 10) * 4,
      y: 3 + Math.floor(i / 10) * 6,
    }));
    for (const e of list) sfm.placeThing(e.x, e.y, e.type as never, { angle: 90, props: { ambush: true } });
    sfm
      .props()
      .filter((p) => p.mount !== 'wall' && p.mount !== 'ceiling')
      .slice(0, 60)
      .forEach((p, i) => sfm.placeThing(3 + (i % 20) * 2, 27 + Math.floor(i / 20) * 2, 'decoration', { props: { art: p.id } }));
    sfm.effects().forEach((e, i) => sfm.placeThing(3 + (i % 21) * 2, 34 + Math.floor(i / 21) * 2, 'decoration', { props: { art: (e as { id: string }).id } }));
    for (let k = 0; k < 30; k++) {
      const size = k < 24 ? 32 : 128;
      const hex = (v: number) => v.toString(16).padStart(2, '0');
      const rows = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => `#${hex(((x * 7 + k * 40) % 200) + 40)}${hex(((y * 5 + k * 13) % 200) + 40)}40`));
      const id = await sfm.addArt(`Own ${k}`, 'sprite', rows);
      sfm.placeThing(3 + (k % 15) * 3, 40 + Math.floor(k / 15) * 3, 'decoration', { props: { art: id! } });
    }
    sfm
      .textures()
      .filter((t) => t.category === 'wall')
      .slice(0, 40)
      .forEach((t, i) => sfm.paint([{ x: 3 + i, y: 46 }], 'wall', t.id));
    return list;
  });
  expect(enemies).toHaveLength(34);
  expect(await page.evaluate(() => window.sfm.play.start(180_000))).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const gpu = await page.evaluate(() => window.sfm.play.gpu());
  /** Checkerboard magenta on the whole screen. */
  const magenta = () =>
    page.evaluate(() => {
      window.sfm.play.simulate({}, 0);
      const gl = (window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } }).__gl.ctx.at(-1)!;
      const W = gl.drawingBufferWidth;
      const H = gl.drawingBufferHeight;
      const px = new Uint8Array(W * H * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let n = 0;
      for (let i = 0; i < px.length; i += 4) {
        const [R, G, B] = [px[i], px[i + 1], px[i + 2]];
        if (R > 50 && B > 30 && R > G * 3 && B > G * 2.2 && R > B * 1.1 && R < B * 1.8) n++;
      }
      return n;
    });
  const standing: Record<string, number> = {};
  for (const e of enemies) {
    await page.evaluate(([x, y]) => {
      window.sfm.play.teleport(x + 0.5, y + 3.5);
      window.sfm.play.face(270, 0);
    }, [e.x, e.y] as const);
    standing[e.id] = await magenta();
  }
  // Awake: walking and attacking frames.
  const awake: Record<string, number> = {};
  const moved = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(24.5, 24.5);
    p.wakeAll();
    for (let i = 0; i < 6; i++) {
      p.setCondition(200, 200);
      p.simulate({}, 0.4);
    }
    return p.state()!.enemies.map((e) => ({ type: e.type, x: e.x, y: e.y }));
  });
  for (const [i, e] of moved.entries()) {
    await page.evaluate(([x, y]) => {
      window.sfm.play.setCondition(200, 200);
      window.sfm.play.teleport(Math.min(45, x + 2.2), y);
      window.sfm.play.face(180, 0);
    }, [e.x, e.y] as const);
    awake[`${i} ${e.type}`] = await magenta();
  }
  console.log('CR2-8 gpu', JSON.stringify(gpu), 'standing', JSON.stringify(standing), 'awake', JSON.stringify(awake));
  expect(gpu.limit).toBe(256);
  expect(gpu.dropped).toBe(0);
  expect(Object.entries(standing).filter(([, n]) => n > 30)).toEqual([]);
  expect(Object.entries(awake).filter(([, n]) => n > 30)).toEqual([]);
  expect(missing).toEqual([]);
  expect(errors).toEqual([]);
});
