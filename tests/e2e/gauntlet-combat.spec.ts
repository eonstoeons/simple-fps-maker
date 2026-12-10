/**
 * Combat gauntlet: weapons, aiming, flying shots, floors that hurt and pickups.
 * Each test states what should happen; most were bugs once (an aim crash, slow automatic
 * weapons, shots through ceilings, flying shots over low enemies, rockets that vanished…).
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { collectErrors, markMapsFor, titleButton, type MpMode } from './helpers';

// The online test: two browsers on one computer use plain local addresses (not mDNS names), so they find each other without a network.
test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

/** An empty project with one long, tall room: inside is x 5…22, y 5…12. The start is at (6, 8) facing east. */
async function arena(page: Page, name: string, settings: Record<string, unknown> = {}): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(
    async ([name, settings]) => {
      const sfm = window.sfm;
      await sfm.newProject(name as string, 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      if (Object.keys(settings as object).length) sfm.setGameSettings(settings as never);
    },
    [name, settings] as const,
  );
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Start the playtest with time held, so only simulate() and fire() move it on. */
async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

test.describe('aiming down the sights', () => {
  test('aiming with the rifle, then switching to the knife, does not throw (slow aim speed)', async ({ page }) => {
    const errors = collectErrors(page);
    await arena(page, 'Aim switch', { aim: { mode: 'hold', speed: 0.5 } });
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.give('rifle');
      sfm.play.simulate({ weapon: 'rifle' }, 0.5);
      sfm.play.simulate({ aim: true }, 1);
      const aimed = sfm.play.state()!.aim.t;
      try {
        sfm.play.simulate({ weapon: 'knife' }, 0.3);
        return { aimed, error: null, weapon: sfm.play.state()!.weapon, after: sfm.play.state()!.aim.t };
      } catch (e) {
        return { aimed, error: String(e), weapon: sfm.play.state()!.weapon, after: -1 };
      }
    });
    expect(r.aimed).toBe(1);
    expect(r.error).toBeNull();
    expect(r.weapon).toBe('knife');
    expect(r.after).toBe(0);
    expect(errors).toEqual([]);
  });

  test('quick load while aiming, back to a save holding the knife, does not throw', async ({ page }) => {
    await arena(page, 'Aim load', { aim: { mode: 'hold' } });
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      // Save holding the knife; then take the pistol and aim it; then load.
      sfm.play.simulate({ weapon: 'knife' }, 0.5);
      const saved = sfm.play.quickSave();
      sfm.play.simulate({ weapon: 'pistol' }, 0.5);
      sfm.play.simulate({ aim: true }, 0.5);
      const aimed = sfm.play.state()!.aim.t;
      let error: string | null = null;
      try {
        sfm.play.quickLoad();
      } catch (e) {
        error = String(e);
      }
      const s = sfm.play.state()!;
      return { saved, aimed, error, weapon: s.weapon, after: s.aim.t };
    });
    expect(r.saved).toBe(true);
    expect(r.aimed).toBe(1);
    expect(r.error).toBeNull();
    expect(r.weapon).toBe('knife');
    expect(r.after).toBe(0);
  });

  test('restarting while aiming does not throw, and the game starts again not aiming', async ({ page }) => {
    // The game starts with the knife only: after a restart the weapon in hand cannot aim.
    await arena(page, 'Aim restart', { aim: { mode: 'hold', speed: 0.5 }, weapons: { pistol: { start: false }, knife: { start: true } } });
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.give('rifle');
      sfm.play.simulate({ weapon: 'rifle' }, 0.5);
      sfm.play.simulate({ aim: true }, 1);
      const aimed = sfm.play.state()!.aim.t;
      let error: string | null = null;
      try {
        sfm.play.restart();
        sfm.play.simulate({}, 0.2);
      } catch (e) {
        error = String(e);
      }
      const s = sfm.play.state()!;
      return { aimed, error, weapon: s.weapon, after: s.aim.t };
    });
    expect(r.aimed).toBe(1);
    expect(r.error).toBeNull();
    expect(r.weapon).toBe('knife');
    expect(r.after).toBe(0);
  });

  test('in the running game, switching from an aimed rifle to the knife gives no page errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await arena(page, 'Aim live', { aim: { mode: 'hold', speed: 0.5 } });
    await play(page);
    await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.give('rifle');
      sfm.play.simulate({ weapon: 'rifle' }, 0.5);
      sfm.play.simulate({ aim: true }, 1);
      // Let the game run by itself while the switch happens.
      sfm.play.holdTime(false);
    });
    // As pressing 1: select the knife; the aim button is let go.
    await page.evaluate(() => window.sfm.play.slot(1));
    await page.waitForTimeout(1200);
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => window.sfm.play.state()!.weapon)).toBe('knife');
  });
});

test.describe('weapons', () => {
  test('holding fire gives the shots per second set in Game settings (rifle, SMG, minigun)', async ({ page }) => {
    const errors = collectErrors(page);
    await arena(page, 'Rate', { weapons: { rifle: { magazine: 500 }, minigun: { magazine: 500 }, smg: { magazine: 500 } } });
    await play(page);
    const out = await page.evaluate(() => {
      const sfm = window.sfm;
      const res: Record<string, number> = {};
      for (const w of ['rifle', 'smg', 'minigun'] as const) {
        sfm.play.give(w);
        sfm.play.simulate({ weapon: w }, 0.5);
        const before = sfm.play.state()!.shots;
        sfm.play.fire(3);
        res[w] = (sfm.play.state()!.shots - before) / 3;
        sfm.play.simulate({}, 0.5);
      }
      return res;
    });
    // Settings: rifle 10/s, smg 13/s, minigun 18/s (the minigun spins up for 0.4 s first).
    expect(out.rifle).toBeGreaterThan(9.5);
    expect(out.rifle).toBeLessThan(10.5);
    expect(out.smg).toBeGreaterThan(12.3);
    expect(out.smg).toBeLessThan(13.7);
    expect(out.minigun).toBeGreaterThan(((3 - 0.4) * 18 * 0.95) / 3);
    expect(out.minigun).toBeLessThan(((3 - 0.4) * 18 * 1.05) / 3);
    expect(errors).toEqual([]);
  });

  test('the pistol still fires at its own rate, and an empty gun clicks once per press', async ({ page }) => {
    await arena(page, 'Pistol', { player: { startAmmo: { bullets: 0 } } });
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      // 3.3 shots per second for 2 s: the first shot at once, then one every 0.3 s.
      const before = sfm.play.state()!.shots;
      sfm.play.fire(2);
      const shots = sfm.play.state()!.shots - before;
      // Empty it, then hold fire: no more shots (it clicks, and takes out the knife).
      sfm.play.fire(4);
      sfm.play.simulate({}, 0.5);
      return { shots, ammo: sfm.play.state()!.ammo, weapon: sfm.play.state()!.weapon };
    });
    expect(r.shots).toBe(7);
    expect(r.ammo === 0 || r.weapon === 'knife').toBe(true);
  });

  test('switching away and straight back does not make a weapon fire sooner; the other weapon is ready once raised', async ({ page }) => {
    await arena(page, 'Switch wait', { player: { startAmmo: { shells: 40 } } });
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.give('shotgun');
      sfm.play.simulate({ weapon: 'shotgun' }, 0.5);
      /** Hold fire from now until the next shot: seconds it took (or -1). */
      const untilShot = (max: number) => {
        const before = sfm.play.state()!.shots;
        for (let t = 1; t <= Math.round(max * 60); t++) {
          sfm.play.fire(1 / 60);
          if (sfm.play.state()!.shots > before) return t / 60;
        }
        return -1;
      };
      // Shotgun (1.05 shots a second), then the pistol and straight back to the shotgun.
      sfm.play.fire(1 / 60);
      let t = 1 / 60;
      sfm.play.simulate({ weapon: 'pistol' }, 0.32);
      sfm.play.simulate({ weapon: 'shotgun' }, 0.32);
      t += 0.64;
      const back = t + untilShot(2);
      // The pistol right after a shotgun shot: ready as soon as it is up.
      sfm.play.simulate({}, 2);
      sfm.play.fire(1 / 60);
      sfm.play.simulate({ weapon: 'pistol' }, 0);
      const pistol = untilShot(2);
      return { back, pistol, weapon: sfm.play.state()!.weapon };
    });
    expect(r.back).toBeGreaterThanOrEqual(0.93);
    expect(r.back).toBeLessThan(1.1);
    expect(r.weapon).toBe('pistol');
    expect(r.pistol).toBeGreaterThan(0);
    expect(r.pistol).toBeLessThanOrEqual(0.4);
  });

  test('Shots / s: Game settings and the manual give the rate the game really fires at, reloads included (rocket launcher, crossbow)', async ({ page }) => {
    const errors = collectErrors(page);
    // The rocket launcher with its own numbers (2 shots a second, 1 s reload); the crossbow as it comes (1 a second, 1.8 s reload).
    await arena(page, 'Real rate', { weapons: { rocket: { shotsPerSecond: 2, reload: 1 } }, player: { startAmmo: { rockets: 30, bolts: 40 } } });
    const set = await page.evaluate(() => window.sfm.gameSettings().weapons);
    // What the words say: with Magazine 1, one shot every 1 ÷ Shots/s + Reload seconds.
    const rule = 'once every 1 ÷ Shots/s + Reload seconds';
    const byTheWords = (w: 'rocket' | 'crossbow') => 1 / (1 / set[w].shotsPerSecond + set[w].reload);

    await page.getByTestId('open-game-settings').click();
    await page.getByTestId('game-settings-tabs').getByText('Weapons', { exact: true }).click();
    const tip = (await page.getByTestId('gs-weapons').locator('thead th', { hasText: 'Shots / s' }).getAttribute('data-tip')) ?? '';
    const shown = async (w: string) => Number(/≈ ([\d.]+)\/s with reloads/.exec((await page.getByTestId(`gs-weapon-${w}-real-rate`).textContent()) ?? '')?.[1]);
    const label = { rocket: await shown('rocket'), crossbow: await shown('crossbow'), shortbow: await shown('shortbow') };
    // Weapons that hold more than one round show no second rate (the Repeating crossbow 8, the Fantasy crossbow 3, the pistol 12).
    const more = await Promise.all(['repeater', 'fantasyxbow', 'pistol'].map((w) => page.getByTestId(`gs-weapon-${w}-real-rate`).count()));
    await page.getByTestId('game-settings-done').click();
    const manual = readFileSync(resolve('MANUAL.md'), 'utf8');

    // The real game: hold fire and time six shots of each.
    await play(page);
    const real = await page.evaluate(() => {
      const p = window.sfm.play;
      const out: Record<string, number> = {};
      for (const w of ['rocket', 'crossbow'] as const) {
        p.give(w);
        p.simulate({ weapon: w }, 0.6);
        const times: number[] = [];
        let shots = p.state()!.shots;
        for (let t = 1; t <= 60 * 18 && times.length < 6; t++) {
          const s = p.fire(1 / 60);
          if (s.shots > shots) {
            times.push(t / 60);
            shots = s.shots;
          }
        }
        out[w] = times.length < 6 ? 0 : 5 / (times[5] - times[0]);
        p.simulate({}, 0.5);
      }
      return out;
    });

    expect(tip).toContain(`with Magazine 1 a weapon fires ${rule}`);
    expect(tip).not.toContain('crossbows');
    expect(tip).not.toContain('trigger');
    expect(manual).toContain(`So a weapon with **Magazine** 1 fires ${rule}`);
    expect(manual).not.toContain('(the rocket launcher, bows and crossbows)');
    expect(more).toEqual([0, 0, 0]);
    // Rocket launcher 1 ÷ 2 + 1 = 1.5 s a shot (0.67 a second); crossbow 1 ÷ 1 + 1.8 = 2.8 s (0.36 a second).
    for (const w of ['rocket', 'crossbow'] as const) {
      expect(Math.abs(label[w] - byTheWords(w))).toBeLessThanOrEqual(0.006);
      expect(Math.abs(real[w] / byTheWords(w) - 1)).toBeLessThan(0.03);
    }
    expect(label.rocket).toBe(0.67);
    expect(label.crossbow).toBe(0.36);
    // A bow also takes its draw: 1 ÷ 1.6 + 0.3 + 0.5 s.
    expect(label.shortbow).toBe(0.7);
    expect(errors).toEqual([]);
  });

  test('restarting while drawing a bow does not shoot an arrow by itself', async ({ page }) => {
    await arena(page, 'Bow restart', { weapons: { shortbow: { start: true }, pistol: { start: false } }, player: { startAmmo: { arrows: 10 } } });
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      let s = sfm.play.state()!;
      const weapon = s.weapon;
      // Draw the bow (fire held), then restart the map from the pause menu.
      sfm.play.simulate({ fire: true }, 0.3);
      const drawing = sfm.play.state()!.draw;
      s = sfm.play.restart();
      const shotsAfterRestart = s.shots;
      s = sfm.play.simulate({}, 0.1);
      return { weapon, drawing, shotsAfterRestart, shotsLater: s.shots, flying: s.shotsFlying.length };
    });
    expect(r.weapon).toBe('shortbow');
    expect(r.drawing).toBeGreaterThan(0);
    // Nobody pressed fire after the restart: no arrow should fly.
    expect(r.flying).toBe(0);
    expect(r.shotsLater).toBe(r.shotsAfterRestart);
  });

  test('a quick load or a weapon switch while drawing a bow does not shoot an arrow by itself', async ({ page }) => {
    await arena(page, 'Bow load', { weapons: { shortbow: { start: true }, pistol: { start: true } }, player: { startAmmo: { arrows: 10 } } });
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.simulate({ weapon: 'shortbow' }, 0.5);
      // Quick load while drawing (the save was made with the bow at rest).
      const saved = sfm.play.quickSave();
      sfm.play.simulate({ fire: true }, 0.3);
      const drawing1 = sfm.play.state()!.draw;
      let s = sfm.play.quickLoad()!;
      const shots1 = s.shots;
      s = sfm.play.simulate({}, 0.3);
      const load = { drawing: drawing1, weapon: s.weapon, extra: s.shots - shots1, flying: s.shotsFlying.length };
      // Switch to the pistol while drawing, and let go of fire as it switches.
      sfm.play.simulate({ fire: true }, 0.3);
      const drawing2 = sfm.play.state()!.draw;
      const shots2 = sfm.play.state()!.shots;
      s = sfm.play.simulate({ weapon: 'pistol' }, 0.6);
      const swap = { drawing: drawing2, weapon: s.weapon, extra: s.shots - shots2, flying: s.shotsFlying.length };
      return { saved, load, swap };
    });
    expect(r.saved).toBe(true);
    expect(r.load.drawing).toBeGreaterThan(0);
    expect(r.load.weapon).toBe('shortbow');
    expect(r.load.extra).toBe(0);
    expect(r.load.flying).toBe(0);
    expect(r.swap.drawing).toBeGreaterThan(0);
    expect(r.swap.weapon).toBe('pistol');
    expect(r.swap.extra).toBe(0);
    expect(r.swap.flying).toBe(0);
  });

  test('dying while drawing a bow and coming back (deathmatch) does not shoot an arrow by itself', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Bow respawn', 'empty');
      sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 });
      sfm.placePlayerStart(6, 10, 0);
      sfm.setGameSettings({
        // TDY: new games protect a player for 2 s after (re)spawning; this test hurts players at once, so it turns that off.
        multiplayer: { enabled: true, internet: false, deathmatch: { fragLimit: 0, timeLimit: 0, spawnProtection: 0 } },
        weapons: { shortbow: { start: true } },
        player: { startAmmo: { arrows: 10 } },
      } as never);
      for (const [x, y] of [
        [6, 6],
        [6, 15],
        [22, 6],
        [22, 15],
      ])
        sfm.placeThing(x, y, 'start_dm', { angle: 0 });
    });
    // Spec 1 §6.1: each mode has its own title button, shown when a map is for it.
    await markMapsFor(page, 'deathmatch');
    expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
    await page.getByTestId(titleButton('deathmatch')).click();
    await expect(page.getByTestId('mp-screen')).toBeVisible();
    await page.getByTestId('mp-name').fill('Archer');
    await page.getByTestId('mp-bots-menu').click();
    await page.getByTestId('mp-mode-deathmatch').click();
    await page.getByTestId('mp-bots').fill('1');
    await page.getByTestId('mp-start-bots').click();
    await expect(page.getByTestId('play-view')).toBeVisible();
    await expect.poll(async () => (await page.evaluate(() => window.sfm.play.match()))?.fighters.length).toBe(2);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.holdTime(true);
      sfm.play.simulate({ weapon: 'shortbow' }, 0.5);
      sfm.play.simulate({ fire: true }, 0.3);
      const drawing = sfm.play.state()!.draw;
      sfm.play.damage(1000);
      const dead = sfm.play.state()!.dead;
      const shots = sfm.play.state()!.shots;
      sfm.play.simulate({}, 6);
      const back = sfm.play.state()!.dead ? sfm.play.respawn() : true;
      const s = sfm.play.simulate({}, 0.3);
      return { drawing, dead, back, alive: !s.dead, extra: s.shots - shots };
    });
    expect(r.drawing).toBeGreaterThan(0);
    expect(r.dead).toBe(true);
    expect(r.back).toBe(true);
    expect(r.alive).toBe(true);
    expect(r.extra).toBe(0);
  });

  test('picking up a weapon you have says how much ammunition you really got', async ({ page }) => {
    await arena(page, 'Pickup message');
    await page.evaluate(() => window.sfm.placeThing(10, 8, 'weapon_shotgun'));
    await page.evaluate(() => window.sfm.placeThing(12, 8, 'weapon_shotgun'));
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.teleport(10.5, 8.5);
      sfm.play.simulate({}, 0.1);
      sfm.play.setReserve('shells', 58); // 2 below the most (60)
      sfm.play.teleport(12.5, 8.5);
      const s = sfm.play.simulate({}, 0.1);
      return { after: s.reserve.shells, taken: s.pickups.filter((p) => p.taken).length };
    });
    expect(r.after).toBe(60);
    expect(r.taken).toBe(2);
    await expect(page.getByTestId('play-view')).toContainText(/Shotgun: \+2 shells/);
  });

  test('give and setReserve allow the extra ammunition a backpack gives', async ({ page }) => {
    await arena(page, 'Backpack');
    await page.evaluate(() => window.sfm.placeThing(10, 8, 'power_backpack'));
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      const plain = sfm.play.setReserve('bullets', 100000).reserve.bullets;
      sfm.play.teleport(10.5, 8.5);
      sfm.play.simulate({}, 0.1);
      const packed = sfm.play.setReserve('bullets', 100000).reserve.bullets;
      sfm.play.setReserve('bullets', packed - 5);
      const given = sfm.play.give('rifle').reserve.bullets;
      return { plain, packed, given };
    });
    expect(r.packed).toBeGreaterThan(r.plain);
    expect(r.given).toBe(r.packed);
  });

  test('sanity: your own rocket hurts at most half; a grenade goes off at 2 s', async ({ page }) => {
    await arena(page, 'Rockets', { player: { startAmmo: { rockets: 10, grenades: 10 } } });
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.give('rocket');
      sfm.play.simulate({ weapon: 'rocket' }, 0.5);
      // Face the west wall from 1.2 cells away.
      sfm.play.teleport(6.4, 8.5);
      sfm.play.face(180);
      sfm.play.setCondition(200, 0);
      sfm.play.fire(0.6);
      const self1 = 200 - sfm.play.state()!.health;
      sfm.play.give('grenade');
      sfm.play.simulate({ weapon: 'grenade' }, 0.5);
      sfm.play.teleport(10.5, 8.5);
      sfm.play.face(0, -0.3);
      sfm.play.fire(1 / 60);
      const before = sfm.play.state()!.explosions;
      sfm.play.simulate({}, 1.9);
      const at19 = sfm.play.state()!.explosions;
      sfm.play.simulate({}, 0.2);
      const at21 = sfm.play.state()!.explosions;
      return { self1, before, at19, at21 };
    });
    expect(r.self1).toBeGreaterThan(0);
    expect(r.self1).toBeLessThanOrEqual(45);
    expect(r.at19).toBe(r.before);
    expect(r.at21).toBeGreaterThan(r.at19);
  });

  test('a rocket fired straight up under a low ceiling goes off below the ceiling, not inside it', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Low ceiling', 'empty');
      // Just tall enough for the player (6 height steps).
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 6 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.setGameSettings({ player: { startAmmo: { rockets: 10 } } } as never);
    });
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.give('rocket');
      sfm.play.simulate({ weapon: 'rocket' }, 0.5);
      sfm.play.teleport(10.5, 8.5);
      // Looking as far up as the mouse goes.
      sfm.play.face(0, 1.15);
      sfm.play.setCondition(200, 0);
      const before = sfm.play.state()!.explosions;
      const s = sfm.play.fire(1 / 30);
      return { before, explosions: s.explosions, hit: s.lastHit, floor: s.z, health: s.health };
    });
    expect(r.explosions).toBeGreaterThan(r.before);
    expect(r.hit!.z).toBeLessThan(r.floor + 6);
    // Point blank, the blast hurts the shooter (at most half a rocket).
    expect(r.health).toBeLessThan(200);
    expect(r.health).toBeGreaterThanOrEqual(155);
  });
});

test.describe('flying shots', () => {
  test('a plasma bolt, crossbow bolt or rocket fired straight ahead hits a Hellhound or Skitter in front, as a pistol shot does', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Low enemies', 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.setGameSettings({
        player: { startAmmo: { cells: 100, bolts: 20, rockets: 10 } },
        enemies: { hound: { health: 1000 }, skitter: { health: 1000 } },
      } as never);
      sfm.placeThing(10, 8, 'enemy_hound', { angle: 180, props: { ambush: true } });
      sfm.placeThing(16, 11, 'enemy_skitter', { angle: 180, props: { ambush: true } });
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('play-view')).toBeVisible();
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.holdTime(true);
      const out: Record<string, number> = {};
      for (const kind of ['hound', 'skitter'] as const) {
        const e = sfm.play.state()!.enemies.find((q) => q.type === kind)!;
        const hp = () => sfm.play.state()!.enemies.find((q) => q.id === e.id)!.health;
        for (const w of ['pistol', 'plasma', 'crossbow', 'rocket'] as const) {
          if (w !== 'pistol') sfm.play.give(w);
          sfm.play.simulate({ weapon: w }, 0.5);
          sfm.play.teleport(6.5, 8.5);
          sfm.play.moveEnemy(e.id, 10.5, 8.5);
          // The other one out of the way.
          for (const o of sfm.play.state()!.enemies) if (o.id !== e.id) sfm.play.moveEnemy(o.id, 20.5, 11.5);
          sfm.play.face(0, 0);
          const before = hp();
          sfm.play.fire(1 / 60);
          sfm.play.simulate({}, 0.5);
          out[`${kind} ${w}`] = before - hp();
        }
      }
      return out;
    });
    for (const [what, damage] of Object.entries(r)) expect(damage, what).toBeGreaterThan(0);
  });

  test('a flying shot set to 0 damage does no damage', async ({ page }) => {
    await arena(page, 'Zero damage', { weapons: { plasma: { damage: 0 } }, player: { startAmmo: { cells: 100 } } });
    await page.evaluate(() => window.sfm.placeThing(10, 8, 'enemy_soldier', { angle: 180, props: { ambush: true } }));
    await play(page);
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.give('plasma');
      sfm.play.simulate({ weapon: 'plasma' }, 0.5);
      sfm.play.teleport(6.5, 8.5);
      const e = sfm.play.state()!.enemies[0];
      sfm.play.moveEnemy(e.id, 10.5, 8.5);
      sfm.play.face(0, 0);
      const before = sfm.play.state()!.enemies[0].health;
      const shots = sfm.play.state()!.shots;
      sfm.play.fire(0.5);
      sfm.play.simulate({}, 0.5);
      return { before, after: sfm.play.state()!.enemies[0].health, fired: sfm.play.state()!.shots - shots };
    });
    expect(r.fired).toBeGreaterThan(0);
    expect(r.after).toBe(r.before);
  });

  test('a rocket with a long range flies all of it and goes off at the end', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Long hall', 'empty');
      // A hall 156 cells long: inside is x 2…157.
      sfm.buildLevel({ width: 160, height: 12, rooms: [{ id: 'hall', x: 1, y: 2, w: 158, h: 7 }], start: 'hall' }, { replace: true });
      sfm.setGameSettings({ weapons: { rocket: { range: 140 } }, player: { startAmmo: { rockets: 10 } } } as never);
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('play-view')).toBeVisible();
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.holdTime(true);
      sfm.play.give('rocket');
      sfm.play.simulate({ weapon: 'rocket' }, 0.5);
      sfm.play.teleport(2.6, 5.5);
      sfm.play.face(0, 0);
      const before = sfm.play.state()!.explosions;
      sfm.play.fire(1 / 60);
      // 140 cells at 13 a second: about 10.8 s. Past 8 s it is still on its way.
      const at9 = sfm.play.simulate({}, 9);
      const flying9 = at9.shotsFlying.length;
      // Then watch for the blast (it shows for a moment only).
      let explosions = before;
      let s = at9;
      for (let i = 0; i < 30 && s.shotsFlying.length; i++) {
        s = sfm.play.simulate({}, 0.1);
        explosions = Math.max(explosions, s.explosions);
      }
      return { before, flying9, x9: at9.shotsFlying[0]?.x ?? null, explosions, hit: s.lastHit, flying: s.shotsFlying.length };
    });
    expect(r.flying9).toBe(1);
    expect(r.x9!).toBeGreaterThan(100);
    expect(r.flying).toBe(0);
    expect(r.explosions).toBeGreaterThan(r.before);
    // It went off at the end of its range, in the open (not at the far wall).
    expect(r.hit!.x).toBeGreaterThan(135);
    expect(r.hit!.x).toBeLessThan(150);
  });

  test('a grenade lobbed up into the open sky comes down and goes off', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Yard', 'empty');
      // An open yard with a low sky: a grenade lobbed upwards goes past the top of the walls.
      sfm.createRoom(4, 4, 20, 10, { ceiling: 'sky', roomHeight: 8 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.setGameSettings({ player: { startAmmo: { grenades: 10 } } } as never);
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('play-view')).toBeVisible();
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.holdTime(true);
      sfm.play.give('grenade');
      sfm.play.simulate({ weapon: 'grenade' }, 0.5);
      sfm.play.teleport(6.5, 8.5);
      sfm.play.face(0, 1.2);
      const before = sfm.play.state()!.explosions;
      sfm.play.fire(1 / 60);
      let highest = 0;
      for (let i = 0; i < 20; i++) {
        const s = sfm.play.simulate({}, 0.05);
        for (const g of s.shotsFlying) highest = Math.max(highest, g.z);
      }
      sfm.play.simulate({}, 1.5);
      return { before, highest, explosions: sfm.play.state()!.explosions };
    });
    expect(r.highest).toBeGreaterThan(8);
    expect(r.explosions).toBeGreaterThan(r.before);
  });

  test('an arrow or bolt that lands on a raised lift lies on it, rides it down, and can be picked up there', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    // A ledge (x 3…8, height 8) with a lift at (8, 6), up at 8 to begin with; a button at (3, 6) sends it down to 0.
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Shafts on a lift', 'empty');
      sfm.createRoom(2, 2, 14, 10, { roomHeight: 24 });
      const ledge: { x: number; y: number }[] = [];
      for (let y = 3; y <= 10; y++) for (let x = 3; x <= 8; x++) ledge.push({ x, y });
      sfm.select(ledge);
      sfm.setHeights({ floorHeight: 8 });
      sfm.setLift([{ x: 8, y: 6 }], { to: 0, wait: 3 });
      sfm.select([3, 4, 5, 7, 8, 9, 10].map((y) => ({ x: 8, y })));
      sfm.setHeights({ floorHeight: 0 });
      const button = sfm.placeThing(3, 6, 'button', { angle: 180 })!;
      if (!sfm.linkSwitch(button, 8, 6)) throw new Error(JSON.stringify(sfm.lastError()));
      sfm.placePlayerStart(4, 6, 0);
      sfm.placeThing(13, 9, 'exit');
      // Every arrow and bolt can be picked up again; they fly straight.
      const straight = { recover: 100, spread: 0, drop: 0 };
      sfm.setGameSettings({
        weapons: { crossbow: { archery: straight }, shortbow: { archery: straight } },
        player: { startAmmo: { bolts: 10, arrows: 10 } },
      } as never);
    });
    await expect(page.getByTestId('editor')).toBeVisible();
    await play(page);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      const shafts = () => p.state()!.pickups.filter((pk) => pk.type === 'ammo_bolts' || pk.type === 'ammo_arrows');
      // From the ledge, 2 cells west of the lift, shoot down onto its middle: a bolt, then an arrow.
      p.give('crossbow');
      p.give('shortbow');
      p.teleport(6.5, 6.5);
      p.simulate({ weapon: 'crossbow' }, 0.6);
      p.face(0, -0.29);
      p.fire(1 / 60);
      p.simulate({}, 0.5);
      p.simulate({ weapon: 'shortbow' }, 0.6);
      p.face(0, -0.29);
      p.drawAndRelease(0.6);
      p.simulate({}, 0.5);
      const landed = shafts();
      // The button sends the lift down; the player waits beside it at the bottom, then steps on.
      p.teleport(3.5, 6.5);
      p.face(180);
      p.use(0.05);
      p.teleport(10.5, 6.5);
      const down = p.simulate({}, 1);
      const lowered = shafts();
      const before = { bolts: down.reserve.bolts, arrows: down.reserve.arrows };
      p.face(180);
      const after = p.simulate({ forward: 1 }, 0.6);
      return { landed, liftAt: down.lifts[0].pos, lowered, before, after: { x: after.x, bolts: after.reserve.bolts, arrows: after.reserve.arrows } };
    });
    // Both landed on the lift (in its cell), at its height then, 8; it went down to 0 and they went with it.
    expect(r.landed.map((pk) => pk.type).sort()).toEqual(['ammo_arrows', 'ammo_bolts']);
    for (const pk of r.landed) {
      expect(Math.floor(pk.x)).toBe(8);
      expect(Math.floor(pk.y)).toBe(6);
      expect(pk.z).toBe(8);
    }
    expect(r.liftAt).toBe(0);
    expect(r.lowered.map((pk) => pk.z)).toEqual([0, 0]);
    // Stepping onto the lift picks them up.
    expect(r.after.x).toBeLessThan(9);
    expect(r.after.bolts).toBe(r.before.bolts + 1);
    expect(r.after.arrows).toBe(r.before.arrows + 1);
    expect(errors).toEqual([]);
  });
});

test.describe('shots and floors', () => {
  test('a pistol shot or a knife does not hit an enemy on the floor above through the ceiling', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    const ids = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Two storeys', 'empty');
      sfm.createRoom(4, 4, 20, 10);
      sfm.placePlayerStart(6, 8, 0);
      sfm.addFloor('top');
      sfm.createRoom(4, 4, 20, 10);
      // A soldier upstairs, right above the player start.
      const soldier = sfm.placeThing(6, 8, 'enemy_soldier', { angle: 0, props: { ambush: true } });
      sfm.switchFloor(0);
      return { soldier };
    });
    expect(ids.soldier).not.toBeNull();
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('play-view')).toBeVisible();
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.holdTime(true);
      const s0 = sfm.play.state()!;
      const e0 = s0.enemies[0];
      // Look up at the ceiling and shoot the pistol once.
      sfm.play.face(0, 1.0);
      sfm.play.fire(1 / 60);
      sfm.play.simulate({}, 0.5);
      const afterPistol = sfm.play.state()!.enemies[0];
      // The knife, looking a little up.
      sfm.play.simulate({ weapon: 'knife' }, 0.5);
      sfm.play.face(0, 0.6);
      sfm.play.fire(1 / 60);
      sfm.play.simulate({}, 0.5);
      const afterKnife = sfm.play.state()!.enemies[0];
      return { player: { z: s0.z }, e0, afterPistol, afterKnife };
    });
    expect(r.e0.z).toBeGreaterThan(r.player.z + 8);
    expect(r.afterPistol.health).toBe(r.e0.health);
    expect(r.afterKnife.health).toBe(r.e0.health);
  });

  test('through a floor only 1 step thick: no shot or flying shot from below hits an enemy upstairs, none from above one downstairs', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Thin floor', 'empty');
      // Floors are 10 height steps apart: a room 9 high leaves a floor 1 step thick above it.
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 9 });
      sfm.placePlayerStart(6, 8, 0);
      // A tall Demon downstairs, under where the player will stand upstairs.
      sfm.placeThing(16, 10, 'enemy_demon', { angle: 180, props: { ambush: true } });
      sfm.addFloor('top');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 9 });
      // A soldier upstairs.
      sfm.placeThing(10, 8, 'enemy_soldier', { angle: 0, props: { ambush: true } });
      sfm.switchFloor(0);
      sfm.setGameSettings({
        player: { startAmmo: { cells: 100, arrows: 30, bolts: 30 } },
        enemies: { soldier: { health: 1000 }, demon: { health: 1000 } },
        weapons: { shortbow: { archery: { drop: 0 } }, crossbow: { archery: { drop: 0 } } },
      } as never);
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('play-view')).toBeVisible();
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.holdTime(true);
      const s0 = sfm.play.state()!;
      const soldier = s0.enemies.find((e) => e.type === 'soldier')!;
      const demon = s0.enemies.find((e) => e.type === 'demon')!;
      const hp = (id: string) => sfm.play.state()!.enemies.find((e) => e.id === id)!.health;
      const out: Record<string, number> = {};
      const fired: Record<string, number> = {};
      for (const w of ['pistol', 'knife', 'plasma', 'shortbow', 'crossbow'] as const) {
        if (w !== 'pistol' && w !== 'knife') sfm.play.give(w);
        sfm.play.simulate({ weapon: w }, 0.5);
        // From below: right under the soldier, looking up; and from a few cells away, aiming at the ceiling under it.
        for (const [x, pitch] of [
          [10.5, 1.15],
          [10.2, 0.9],
          [7.5, 0.25],
        ] as const) {
          sfm.play.moveEnemy(soldier.id, 10.5, 8.5, 1);
          sfm.play.teleport(x, 8.5);
          sfm.play.setCondition(200, 200);
          sfm.play.face(0, w === 'knife' ? Math.min(pitch, 0.6) : pitch);
          const before = hp(soldier.id);
          const shots = sfm.play.state()!.shots;
          sfm.play.drawAndRelease(0.5);
          // Long enough for the shot to land, and for a crossbow to wind the next bolt.
          sfm.play.simulate({}, 3);
          out[`up ${w} from ${x}`] = before - hp(soldier.id);
          fired[`up ${w} from ${x}`] = sfm.play.state()!.shots - shots;
        }
        // From above: upstairs, right over the Demon, looking down.
        sfm.play.moveEnemy(demon.id, 16.5, 10.5, 0);
        sfm.play.teleport(16.5, 10.5, 1);
        sfm.play.setCondition(200, 200);
        sfm.play.face(0, w === 'knife' ? -0.6 : -1.15);
        const before = hp(demon.id);
        const shots = sfm.play.state()!.shots;
        const alive = !sfm.play.state()!.dead;
        sfm.play.drawAndRelease(0.5);
        sfm.play.simulate({}, 3);
        out[`down ${w}`] = before - hp(demon.id);
        fired[`down ${w}${alive ? '' : ' (dead)'}`] = sfm.play.state()!.shots - shots;
        sfm.play.setReserve('cells', 100);
        sfm.play.setReserve('arrows', 30);
        sfm.play.setReserve('bolts', 30);
      }
      return { out, fired, soldierZ: soldier.z, playerZ: s0.z };
    });
    expect(r.soldierZ).toBe(r.playerZ + 10);
    for (const [what, n] of Object.entries(r.fired)) expect(n, `${what}: fired`).toBeGreaterThan(0);
    for (const [what, damage] of Object.entries(r.out)) expect(damage, what).toBe(0);
  });

  for (const kind of ['lava', 'acid', 'slime'] as const)
    test(`${kind} hurts a player who hops on it about as much as one who stands in it`, async ({ page }) => {
      await arena(page, `Hop on ${kind}`);
      await page.evaluate((kind) => {
        const sfm = window.sfm;
        const c: { x: number; y: number }[] = [];
        for (let y = 5; y <= 12; y++) for (let x = 10; x <= 22; x++) c.push({ x, y });
        sfm.setHazard(c, kind);
      }, kind);
      await play(page);
      const r = await page.evaluate(() => {
        const sfm = window.sfm;
        sfm.play.teleport(15.5, 8.5);
        // Standing in it for 4 seconds.
        sfm.play.setCondition(200, 0);
        sfm.play.simulate({}, 4);
        const standing = 200 - sfm.play.state()!.health;
        // Hopping on the same floor for 4 seconds (pressing jump each time the player lands).
        sfm.play.setCondition(200, 0);
        sfm.play.simulate({}, 1.5);
        sfm.play.setCondition(200, 0);
        let t = 0;
        while (t < 4) {
          sfm.play.simulate({ jump: true }, 0.42);
          t += 0.42;
        }
        const hopping = 200 - sfm.play.state()!.health;
        // Off it, on the safe floor: no more hurt.
        sfm.play.teleport(6.5, 8.5);
        sfm.play.simulate({}, 0.5);
        sfm.play.setCondition(200, 0);
        sfm.play.simulate({}, 3);
        const safe = 200 - sfm.play.state()!.health;
        return { standing, hopping, safe };
      });
      // 4 hurts in 4 s standing (lava 20, acid 10, slime 5 each); hopping at least half of that.
      expect(r.standing, kind).toBeGreaterThanOrEqual(4 * { lava: 20, acid: 10, slime: 5 }[kind] - 1);
      expect(r.hopping, kind).toBeGreaterThanOrEqual(r.standing * 0.5);
      expect(r.safe, kind).toBe(0);
    });

  test('sanity: an arrow in the wall can be picked up; a longbow arrow goes through one enemy; barrels chain', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Arrows', 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 6, 0);
      sfm.setGameSettings({
        weapons: { shortbow: { archery: { recover: 100, crit: 0 } }, longbow: { archery: { crit: 0, drop: 0 } } },
        player: { startAmmo: { arrows: 20 } },
      } as never);
      // Two zombies in a row on y = 10, and three barrels in a row on y = 12.
      sfm.placeThing(10, 10, 'enemy_zombie', { angle: 180, props: { ambush: true } });
      sfm.placeThing(12, 10, 'enemy_zombie', { angle: 180, props: { ambush: true } });
      sfm.placeThing(10, 12, 'barrel');
      sfm.placeThing(12, 12, 'barrel');
      sfm.placeThing(14, 12, 'barrel');
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('play-view')).toBeVisible();
    const r = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.play.holdTime(true);
      sfm.play.give('shortbow');
      sfm.play.simulate({ weapon: 'shortbow' }, 0.5);
      // Shoot the north wall (y = 4) from (6.5, 6.5).
      sfm.play.face(270);
      sfm.play.drawAndRelease(0.6);
      sfm.play.simulate({}, 0.5);
      let s = sfm.play.state()!;
      const shafts = s.pickups.filter((p) => p.type === 'ammo_arrows' && !p.taken);
      const before = s.reserve.arrows;
      if (shafts[0]) sfm.play.teleport(shafts[0].x, shafts[0].y + 0.2);
      s = sfm.play.simulate({}, 0.1);
      const after = s.reserve.arrows;
      // Longbow at the two zombies from the west, along y = 10.5.
      sfm.play.give('longbow');
      sfm.play.simulate({ weapon: 'longbow' }, 0.5);
      sfm.play.teleport(6.5, 10.5);
      sfm.play.face(0);
      // The shortbow woke them: put them back in a row.
      const ids = sfm.play.state()!.enemies.map((e) => e.id);
      sfm.play.moveEnemy(ids[0], 10.5, 10.5);
      sfm.play.moveEnemy(ids[1], 12.5, 10.5);
      const h0 = sfm.play.state()!.enemies.map((e) => e.health);
      sfm.play.drawAndRelease(1.2);
      sfm.play.simulate({}, 0.15);
      const h1 = sfm.play.state()!.enemies.map((e) => e.health);
      // One pistol shot at the first barrel (from the west, along y = 12.5).
      sfm.play.simulate({ weapon: 'pistol' }, 0.5);
      sfm.play.teleport(6.5, 12.5);
      sfm.play.face(0);
      sfm.play.setCondition(200, 0);
      for (let i = 0; i < 3; i++) sfm.play.fire(0.35);
      sfm.play.simulate({}, 1.5);
      const barrels = sfm.play.state()!.barrels.map((b) => b.gone);
      return { shafts: shafts.length, before, after, h0, h1, barrels };
    });
    expect(r.shafts).toBe(1);
    expect(r.after).toBe(r.before + 1);
    expect(r.h1[0]).toBeLessThan(r.h0[0]);
    expect(r.h1[1]).toBeLessThan(r.h0[1]);
    expect(r.barrels).toEqual([true, true, true]);
  });
});

// ------------------------------------------------------------ online

/** Open the title screen's Multiplayer menu with this player name. */
async function openMultiplayer(page: Page, name: string, mode: MpMode = 'coop'): Promise<void> {
  // Spec 1 §6.1: the title screen offers a mode only when a map is for it.
  await markMapsFor(page, mode);
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await page.getByTestId(titleButton(mode)).click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-name').fill(name);
}

/** A second browser joins the host's game; its page keeps a handle on its data channels (to send raw messages). */
async function connectGuest(page: Page, browser: Browser) {
  await page.getByTestId('mp-invite').click();
  const invite = await page.getByTestId('mp-invite-code').inputValue({ timeout: 15_000 });
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  await ctx.addInitScript(() => {
    const list: RTCDataChannel[] = [];
    (window as unknown as { __chans: RTCDataChannel[] }).__chans = list;
    const orig = RTCPeerConnection.prototype.createDataChannel;
    RTCPeerConnection.prototype.createDataChannel = function (this: RTCPeerConnection, ...a: Parameters<typeof orig>) {
      const c = orig.apply(this, a);
      list.push(c);
      return c;
    };
  });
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

/** Send one raw message from the guest to the host on the reliable channel (as a changed copy of the game could). */
const raw = (guest: Page, m: unknown) =>
  guest.evaluate((m) => {
    const chans = (window as unknown as { __chans: RTCDataChannel[] }).__chans;
    const sure = chans.filter((c) => c.label === 'sure' && c.readyState === 'open').at(-1)!;
    sure.send(JSON.stringify(m));
  }, m);

test('online: a guest’s plasma with a damage boost hits as hard at the host; forged shots of weapons that do not fly are ignored', async ({
  page,
  browser,
}) => {
  test.setTimeout(200_000);
  const hostErrors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Boosted guest', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 }); // inside x 5…24, y 5…16
    sfm.placePlayerStart(6, 6, 0);
    // A damage power-up three cells south of the start, and a sturdy zombie further off.
    sfm.placeThing(6, 9, 'power_damage');
    sfm.placeThing(14, 12, 'enemy_zombie', { angle: 180, props: { ambush: true } });
    sfm.setGameSettings({
      multiplayer: { enabled: true, internet: false },
      weapons: { plasma: { start: true, damage: 20 } },
      player: { startAmmo: { cells: 100 } },
      enemies: { zombie: { health: 1000 } },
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

  // The guest walks onto the damage power-up, a little at a time (so the host sees it walk there), and takes it. It
  // comes in beside the host (spec §7.2), which can be on the host's far side: it goes round the host, as a player would.
  await page.waitForTimeout(1000);
  for (const [wx, wy] of [[7.6, null], [7.6, 9.5], [6.5, 9.5]] as const) {
    for (let i = 0; i < 40; i++) {
      const at = await guest.evaluate(() => window.sfm.play.state()!);
      const ty = wy ?? at.y;
      if (Math.hypot(wx - at.x, ty - at.y) < 0.15) break;
      const angle = (Math.atan2(ty - at.y, wx - at.x) * 180) / Math.PI;
      await guest.evaluate((a) => window.sfm.play.face(a), angle);
      await guest.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 0.05));
      await guest.waitForTimeout(120);
    }
  }
  await expect
    .poll(async () => (await guest.evaluate(() => window.sfm.play.state()!.pickups.find((p) => p.type === 'power_damage')?.taken)) ?? false, {
      timeout: 15_000,
    })
    .toBe(true);
  await guest.evaluate(() => window.sfm.play.simulate({ weapon: 'plasma' }, 0.5));

  // One plasma bolt at the zombie: the host flies it, with the guest's boost (20 damage, doubled).
  const zombie = async () => (await page.evaluate(() => window.sfm.play.state()!.enemies[0]))!;
  const z0 = await zombie();
  // Straight east of the guest, 5 cells away.
  const g = await guest.evaluate(() => window.sfm.play.face(0));
  await page.evaluate(([id, x, y]) => window.sfm.play.moveEnemy(id as string, x as number, y as number), [z0.id, g.x + 5, g.y] as const);
  const before = (await zombie()).health;
  await guest.evaluate(() => window.sfm.play.fire(1 / 60));
  await expect.poll(async () => (await zombie()).health, { timeout: 10_000 }).toBeLessThan(before);
  await page.waitForTimeout(500);
  const damage = before - (await zombie()).health;
  // Unboosted it would be 18 to 22.
  expect(damage).toBeGreaterThanOrEqual(30);
  expect(damage).toBeLessThanOrEqual(50);

  // Forged shots: weapons that do not fly, an unknown one, none named, and one the guest does not have.
  await expect.poll(async () => await page.evaluate(() => window.sfm.play.state()!.shotsFlying.length), { timeout: 10_000 }).toBe(0);
  for (const w of ['pistol', 'knife', 'shotgun', 'nonsense', undefined, 'rocket'])
    await raw(guest, { t: 'ev', ev: { k: 'rocket', x: 10.5, y: 8.5, z: 4, vx: 0, vy: 0, vz: 0, ...(w ? { w } : {}) } });
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.sfm.play.state()!.shotsFlying.length)).toBe(0);
  expect(hostErrors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});
