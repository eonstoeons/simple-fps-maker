/**
 * FAM (owner, 2026-12-11): two family-friendly player options (Options, in the title and pause menus), both off by
 * default and kept with the other options. Disable Gore: blood shows as a puff, falling blood as water, blood decorations
 * are not drawn (only the look; damage and deaths as they are). Paintball Mode: guns, bows, crossbows and plasma shoot
 * blue and green paint balls that splat paint (only the look); rockets and grenades as they are.
 * The game counts what it hid ('gore-hidden') and the balls it drew ('pballb'/'pballg') in state().fx.made.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

type Opts = { noGore?: boolean; paintball?: boolean };

/** A room, the player at its west end facing east, a zombie ahead; `decal`: a pool of blood and a plain prop by the start. */
async function arena(page: Page, opts: Opts | null, decal = false) {
  if (opts) await page.addInitScript((o) => localStorage.setItem('sfm.play.access', JSON.stringify(o)), opts);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (decal) => {
    const s = window.sfm;
    await s.newProject('Family options', 'empty');
    s.createRoom(2, 2, 30, 6);
    s.placePlayerStart(4, 4);
    s.placeThing(12, 4, 'enemy_zombie');
    if (decal) {
      s.placeThing(6, 6, 'decoration', { props: { art: 'blood_pool' } });
      s.placeThing(7, 6, 'decoration', { props: { art: 'shipping_crate' } });
    }
  }, decal);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.face(0);
  });
}

const st = (page: Page) => page.evaluate(() => window.sfm.play.state()!);
/** Let a few frames be drawn (time is held: the effects stay as they are). */
const frames = (page: Page) => page.waitForTimeout(250);
const made = async (page: Page, k: string) => ((await st(page)).fx.made as Record<string, number>)[k] ?? 0;
const zombie = async (page: Page) => (await st(page)).enemies.find((e) => e.type === 'zombie')!;

async function menuSwitches(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  return { gore: page.getByTestId('play-no-gore'), paint: page.getByTestId('play-paintball') };
}

/** A switch in the options: click its row (the box itself is hidden under the switch). */
async function setSwitch(page: Page, id: string, on: boolean) {
  const box = page.getByTestId(id);
  if ((await box.isChecked()) !== on) await box.locator('xpath=..').click();
  await expect(box).toBeChecked({ checked: on });
}

test('both off (the default): blood as before, no paint; the switches are off', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, null);
  const sw = await menuSwitches(page);
  await expect(sw.gore).not.toBeChecked();
  await expect(sw.paint).not.toBeChecked();
  await expect(page.getByText('Removes blood and gore-related visual effects.')).toBeVisible();
  await expect(page.getByText('Replaces conventional ranged ammunition with blue and green paintballs.')).toBeVisible();
  await page.getByTestId('play-resume').click();
  const full = (await zombie(page)).health;
  const s = await page.evaluate(() => window.sfm.play.fire(0.05));
  expect(s.lastHit?.enemy).toBeTruthy();
  expect(s.fx.kinds.blood ?? 0).toBeGreaterThan(0);
  expect((s.fx.kinds.paintb ?? 0) + (s.fx.kinds.paintg ?? 0)).toBe(0);
  expect((await zombie(page)).health).toBeLessThan(full);
  await frames(page);
  expect(await made(page, 'gore-hidden')).toBe(0);
  expect((await made(page, 'pballb')) + (await made(page, 'pballg'))).toBe(0);
  expect(errors).toEqual([]);
});

test('Disable Gore from the pause menu: applies at once, hits and kills as before, kept for next time', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, null);
  await menuSwitches(page);
  await setSwitch(page, 'play-no-gore', true);
  await page.getByTestId('play-resume').click();
  const s = await page.evaluate(() => window.sfm.play.fire(0.05));
  // The game still makes the hit (and its blood): only the look changes.
  expect(s.lastHit?.enemy).toBeTruthy();
  expect(s.fx.kinds.blood ?? 0).toBeGreaterThan(0);
  await frames(page);
  expect(await made(page, 'gore-hidden')).toBeGreaterThan(0);
  // No paint: the other option is its own.
  expect((s.fx.kinds.paintb ?? 0) + (s.fx.kinds.paintg ?? 0)).toBe(0);
  // It still dies.
  for (let i = 0; i < 40 && (await zombie(page)).mode !== 'dead'; i++)
    await page.evaluate(() => {
      window.sfm.play.fire(0.05);
      window.sfm.play.simulate({}, 0.3);
    });
  expect((await zombie(page)).mode).toBe('dead');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sfm.play.access') ?? '{}'))).toMatchObject({ noGore: true });
  expect(errors).toEqual([]);
});

test('Disable Gore hides a pool of blood (not a crate); turned off, it shows again at once', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, { noGore: true }, true);
  await frames(page);
  const hidden = await made(page, 'gore-hidden');
  expect(hidden).toBeGreaterThan(0);
  await menuSwitches(page);
  await setSwitch(page, 'play-no-gore', false);
  await page.getByTestId('play-resume').click();
  const at = await made(page, 'gore-hidden');
  await frames(page);
  expect(await made(page, 'gore-hidden')).toBe(at);
  expect(errors).toEqual([]);
});

test('Paintball Mode, kept from before: every gun, bow, crossbow and plasma shoots paint; rockets and grenades still explode', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page, { paintball: true });
  const sw = await menuSwitches(page);
  await expect(sw.paint).toBeChecked();
  await expect(sw.gore).not.toBeChecked();
  await page.getByTestId('play-resume').click();
  // The pistol on the zombie: a paint splat on it, a ball flying, no blood; it is hurt as before and uses one round.
  const before = await st(page);
  const full = (await zombie(page)).health;
  const s = await page.evaluate(() => window.sfm.play.fire(0.05));
  expect(s.lastHit?.enemy).toBeTruthy();
  expect((s.fx.kinds.paintb ?? 0) + (s.fx.kinds.paintg ?? 0)).toBeGreaterThan(0);
  expect(s.fx.kinds.blood ?? 0).toBe(0);
  expect((await zombie(page)).health).toBeLessThan(full);
  expect(s.ammo).toBe((before.ammo ?? 0) - 1);
  expect((await made(page, 'pballb')) + (await made(page, 'pballg'))).toBeGreaterThan(0);
  // Every gun (at the zombie or the wall behind it): paint only, no sparks, dust or puffs.
  for (const w of ['magnum', 'shotgun', 'double', 'rifle', 'smg', 'minigun', 'sniper']) {
    const r = await page.evaluate((w) => {
      const p = window.sfm.play;
      p.simulate({}, 1);
      p.give(w as never);
      p.simulate({ weapon: w as never }, 0.8);
      p.face(0);
      // (The minigun spins up before it fires.)
      const s = p.fire(w === 'minigun' ? 1.2 : 0.05);
      return { weapon: s.weapon, kinds: s.fx.kinds as Record<string, number>, puffs: s.puffs };
    }, w);
    expect(r.weapon, w).toBe(w);
    expect((r.kinds.paintb ?? 0) + (r.kinds.paintg ?? 0), w).toBeGreaterThan(0);
    expect(r.puffs, w).toBe(0);
    expect(r.kinds.blood ?? 0, w).toBe(0);
    // A shotgun's pellets: both colours.
    if (w === 'shotgun' || w === 'double') {
      expect(r.kinds.paintb ?? 0, w).toBeGreaterThan(0);
      expect(r.kinds.paintg ?? 0, w).toBeGreaterThan(0);
    }
  }
  // Bows, crossbows and plasma: the shot flies, then splats paint where it lands.
  for (const w of ['shortbow', 'longbow', 'crossbow', 'handxbow', 'plasma']) {
    const r = await page.evaluate((w) => {
      const p = window.sfm.play;
      p.simulate({}, 1);
      p.give(w as never);
      p.simulate({ weapon: w as never }, 0.8);
      p.face(0);
      let flew = false;
      let paint = 0;
      let other = 0;
      // A bow is drawn, then let go; a crossbow and plasma fire at once (a short pull: the bolt is still in the air after it).
      if (w.endsWith('bow') && !w.endsWith('xbow') && w !== 'crossbow') p.drawAndRelease(0.6);
      else p.fire(0.03);
      for (let i = 0; i < 60 && !paint; i++) {
        const s = p.simulate({}, 1 / 30);
        if (s.rockets > 0) flew = true;
        const k = s.fx.kinds as Record<string, number>;
        paint = (k.paintb ?? 0) + (k.paintg ?? 0);
        other += (k.splinter ?? 0) + (k.zap ?? 0) + (k.blood ?? 0);
      }
      return { weapon: p.state()!.weapon, flew, paint, other };
    }, w);
    expect(r.weapon, w).toBe(w);
    expect(r.flew, w).toBe(true);
    expect(r.paint, w).toBeGreaterThan(0);
    expect(r.other, w).toBe(0);
  }
  // Rockets and grenades: they explode as before (no paint).
  for (const w of ['rocket', 'grenade']) {
    const r = await page.evaluate((w) => {
      const p = window.sfm.play;
      p.simulate({}, 1);
      p.teleport(4.5, 4.5);
      p.give(w as never);
      p.simulate({ weapon: w as never }, 0.8);
      p.setCondition(200, 200);
      p.face(0);
      p.fire(0.05);
      let boom = 0;
      let paint = 0;
      for (let i = 0; i < 120 && !boom; i++) {
        const s = p.simulate({}, 1 / 30);
        boom = s.explosions;
        const k = s.fx.kinds as Record<string, number>;
        paint += (k.paintb ?? 0) + (k.paintg ?? 0);
      }
      return { weapon: p.state()!.weapon, boom, paint };
    }, w);
    expect(r.weapon, w).toBe(w);
    expect(r.boom, w).toBeGreaterThan(0);
    expect(r.paint, w).toBe(0);
  }
  expect(errors).toEqual([]);
});

test('both on: paint shows (paint is not gore), a knife still shows no blood', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, { noGore: true, paintball: true });
  const s = await page.evaluate(() => window.sfm.play.fire(0.05));
  expect(s.lastHit?.enemy).toBeTruthy();
  expect((s.fx.kinds.paintb ?? 0) + (s.fx.kinds.paintg ?? 0)).toBeGreaterThan(0);
  await frames(page);
  expect(await made(page, 'gore-hidden')).toBe(0);
  // Up close with the knife (no paint: a melee weapon): its blood is hidden.
  const k = await page.evaluate(() => {
    const p = window.sfm.play;
    p.simulate({}, 1);
    p.give('knife' as never);
    p.simulate({ weapon: 'knife' as never }, 0.8);
    const z = p.state()!.enemies.find((e) => e.type === 'zombie')!;
    p.teleport(z.x - 1.1, z.y);
    p.face(0);
    return p.fire(0.05);
  });
  expect(k.weapon).toBe('knife');
  expect(k.fx.kinds.blood ?? 0).toBeGreaterThan(0);
  await frames(page);
  expect(await made(page, 'gore-hidden')).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("the title screen's options (what an exported game opens with): both there; Paintball Mode set there is in the game", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Family options title', 'empty');
    s.createRoom(2, 2, 30, 6);
    s.placePlayerStart(4, 4);
    s.placeThing(12, 4, 'enemy_zombie');
  });
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await page.getByTestId('title-options').click();
  const panel = page.getByTestId('title-options-panel');
  await expect(panel.getByTestId('play-no-gore')).not.toBeChecked();
  await setSwitch(page, 'play-paintball', true);
  await page.getByTestId('title-options-done').click();
  await page.getByTestId('title-new').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  const s = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.face(0);
    return p.fire(0.05);
  });
  expect(s.lastHit?.enemy).toBeTruthy();
  expect((s.fx.kinds.paintb ?? 0) + (s.fx.kinds.paintg ?? 0)).toBeGreaterThan(0);
  expect(s.fx.kinds.blood ?? 0).toBe(0);
  expect(errors).toEqual([]);
});
