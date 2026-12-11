/**
 * The weapon library in real games: pack weapons from src/assets/builtin/weapons/packs are
 * given, picked up, fired, aimed, swung and thrown with their own pictures, numbers and sounds;
 * they survive saving, quick saves and an exported game opened offline, and an online guest can
 * pick one up and use it.
 *
 * The sweep at the end gives and uses every weapon in the pack files and writes
 * test-results/sweep/weapons.json (or into SFM_SWEEP_OUT), which tools/asset-catalog.mjs reads.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors, markMapsFor, titleButton, type MpMode } from './helpers';

test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

/** An empty project with one long, tall room: inside is x 5…22, y 5…12. The start is at (6, 8) facing east. A sturdy soldier waits. */
async function arena(page: Page, name: string, settings: Record<string, unknown> = {}): Promise<void> {
  await page.goto('/');
  // The home screen, or the editor with the last project (the sweep makes several).
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(
    async ([name, settings]) => {
      const sfm = window.sfm;
      await sfm.newProject(name as string, 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(20, 11, 'enemy_soldier', { angle: 180, props: { ambush: true } });
      sfm.setGameSettings({ enemies: { soldier: { health: 10000, damage: 0 } }, aim: { mode: 'hold' }, ...(settings as object) } as never);
    },
    [name, settings] as const,
  );
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

/** Give a weapon and wait until its pictures are loaded. */
async function give(page: Page, id: string): Promise<void> {
  await page.evaluate((id) => {
    const p = window.sfm.play;
    p.give(id as never);
    p.simulate({ weapon: id as never }, 0.5);
  }, id);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.picturesLoading), { timeout: 20_000 }).toBe(0);
}

test('one weapon of each kind from the library: given, fired, hits, and its own pictures drawn', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page, 'Every kind', {
    player: { startAmmo: { bullets: 300, shells: 60, heavy: 60, cells: 300, rockets: 30, grenades: 30, arrows: 60, bolts: 40 } },
  });
  await play(page);
  const kinds: [string, 'hold' | 'tap' | 'draw', number][] = [
    ['compact_pistol', 'tap', 4], // firearm
    ['tactical_shotgun', 'tap', 3], // pellets
    ['burst_rifle', 'tap', 5], // burst
    ['rotary_cannon', 'hold', 5], // spin-up
    ['precision_rifle', 'tap', 6], // scoped
    ['experimental_rifle', 'tap', 6], // energy
    ['magic_staff', 'tap', 5], // magic
    ['scifi_launcher', 'tap', 8], // launcher
    ['militarybow', 'draw', 6], // bow
    ['tether_gun', 'tap', 5], // crossbow
    ['survival_knife', 'tap', 1], // melee
    ['flint_javelin', 'draw', 5], // thrown
  ];
  const out: Record<string, { hurt: number; shots: number; frame: string | null; loaded: boolean | null; sound: string | undefined }> = {};
  for (const [id, how, dist] of kinds) {
    await give(page, id);
    out[id] = await page.evaluate(
      ([how, dist]) => {
        const p = window.sfm.play;
        p.setCondition(200, 100);
        p.teleport(6.5, 8.5);
        p.face(0, 0);
        const e = p.state()!.enemies[0];
        p.moveEnemy(e.id, 6.5 + (dist as number), 8.5);
        const hp = () => p.state()!.enemies[0].health;
        const before = hp();
        const shots0 = p.state()!.shots;
        let frame: string | null = null;
        let loaded: boolean | null = null;
        if (how === 'draw') {
          p.simulate({ fire: true }, 1);
          frame = p.state()!.viewFrame;
          loaded = p.state()!.viewFrameLoaded;
          p.simulate({ fire: false }, 1 / 60);
        } else {
          const st = p.fire(how === 'hold' ? 1.4 : 2 / 60);
          frame = st.viewFrame;
          loaded = st.viewFrameLoaded;
        }
        p.simulate({}, 1.5);
        return { hurt: before - hp(), shots: p.state()!.shots - shots0, frame, loaded, sound: p.state()!.audio.shots.at(-1) };
      },
      [how, dist] as const,
    );
  }
  console.log('[library] each kind', JSON.stringify(out));
  for (const [id] of kinds) {
    expect(out[id].hurt, `${id} hurts`).toBeGreaterThan(0);
    // Its own picture is drawn (and loaded) while it fires or draws.
    expect(out[id].frame, `${id} picture`).toMatch(new RegExp(`^${id}/(?!idle)`));
    expect(out[id].loaded, `${id} picture loaded`).toBe(true);
  }
  // Each plays its own sound preset.
  expect(out.compact_pistol.sound).toBe('pistol');
  expect(out.magic_staff.sound).toBe('spell-arcane');
  // A tap of the burst rifle fires its whole burst.
  expect(out.burst_rifle.shots).toBe(3);
  expect(out.compact_pistol.shots).toBe(1);
  expect(errors).toEqual([]);
});

test('bursts, spin-up and shotgun pellets work as their numbers say', async ({ page }) => {
  await arena(page, 'Mechanics', { player: { startAmmo: { bullets: 300, shells: 60 } } });
  await play(page);
  await give(page, 'rotary_cannon');
  const spin = await page.evaluate(() => {
    const p = window.sfm.play;
    const s0 = p.state()!.shots;
    // Spin-up 0.7 s: nothing in the first half second, then it fires.
    const early = p.fire(0.5).shots - s0;
    const later = p.fire(0.6).shots - s0;
    return { early, later };
  });
  expect(spin.early).toBe(0);
  expect(spin.later).toBeGreaterThan(0);
  await give(page, 'burst_rifle');
  const burst = await page.evaluate(() => {
    const p = window.sfm.play;
    p.simulate({}, 1);
    const s0 = p.state()!.shots;
    // Held for a second: whole bursts of three with a pause between.
    p.fire(1);
    p.simulate({}, 0.5);
    return p.state()!.shots - s0;
  });
  expect(burst % 3).toBe(0);
  expect(burst).toBeGreaterThanOrEqual(6);
  // The slug shotgun fires one slug; the tactical shotgun a spread of pellets (more damage up close than one pellet).
  await give(page, 'slug_shotgun');
  const slug = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(6.5, 8.5);
    p.face(0, 0);
    const e = p.state()!.enemies[0];
    p.moveEnemy(e.id, 9.5, 8.5);
    const before = p.state()!.enemies[0].health;
    p.fire(1 / 60);
    p.simulate({}, 0.5);
    return before - p.state()!.enemies[0].health;
  });
  // One slug of 38 damage (±10%, crits aside).
  expect(slug).toBeGreaterThan(30);
  expect(slug).toBeLessThan(90);
});

test('aiming down the sights on the right mouse button, and a scoped rifle looks through its scope', async ({ page }) => {
  await arena(page, 'Aim', { player: { startAmmo: { bullets: 100, heavy: 60 } } });
  await play(page);
  await give(page, 'compact_pistol');
  const iron = await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 1));
  expect(iron.aim.t).toBe(1);
  // Iron sights, a little closer (1.3 times).
  expect(iron.aim.zoom).toBeCloseTo(1.3, 1);
  expect(iron.viewFrame).toBe('compact_pistol/aim');
  expect(iron.viewFrameLoaded).toBe(true);
  const ironFire = await page.evaluate(() => window.sfm.play.fire(1 / 60, { aim: true }));
  expect(ironFire.viewFrame).toBe('compact_pistol/aimfire');
  await page.evaluate(() => window.sfm.play.simulate({ aim: false }, 1));
  await give(page, 'precision_rifle');
  const scope = await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 1.5));
  // Its scope: 5 times closer, the weapon out of sight.
  expect(scope.aim.zoom).toBeCloseTo(5, 1);
  expect(scope.viewFrame).toBe('scope');
  // A rifle with iron sights (scope 0) aims along them with its own aim picture.
  await page.evaluate(() => window.sfm.play.simulate({ aim: false }, 1));
  await give(page, 'classic_rifle');
  const sights = await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 1.5));
  expect(sights.aim.zoom).toBeCloseTo(1.5, 1);
  expect(sights.viewFrame).toBe('classic_rifle/aim');
});

test('a melee weapon’s swing lands on its hit picture, and its heavy attack on the right mouse button hits harder, later', async ({ page }) => {
  await arena(page, 'Melee');
  await play(page);
  await give(page, 'survival_knife');
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(6.5, 8.5);
    p.face(0, 0);
    const e = p.state()!.enemies[0];
    p.moveEnemy(e.id, 7.4, 8.5);
    const hp = () => p.state()!.enemies[0].health;
    const h0 = hp();
    // Light: light1 shows for 0.05 s, the hit lands on light2.
    const first = p.fire(1 / 60);
    const atOnce = h0 - hp();
    p.simulate({}, 0.05);
    const light = h0 - hp();
    const lightFrame = first.viewFrame;
    p.simulate({}, 1);
    // Heavy (aim): heavy1 0.14 s + heavy2 0.1 s, then heavy3 is the hit.
    const h1 = hp();
    const heavyStart = p.simulate({ aim: true }, 1 / 60);
    p.simulate({ aim: false }, 0.15);
    const early = h1 - hp();
    p.simulate({}, 0.15);
    const heavy = h1 - hp();
    return { atOnce, light, lightFrame, early, heavy, heavyFrame: heavyStart.viewFrame };
  });
  expect(r.atOnce).toBe(0);
  expect(r.light).toBeGreaterThan(0);
  expect(r.lightFrame).toBe('survival_knife/light1');
  expect(r.early).toBe(0);
  expect(r.heavyFrame).toBe('survival_knife/heavy1');
  // 46 against 22 (±10%).
  expect(r.heavy).toBeGreaterThan(r.light * 1.5);
  // Dual knives strike with each hand: once on light2 (0.05 s), again on light4 (0.15 s).
  await give(page, 'dual_knives');
  const dual = await page.evaluate(() => {
    const p = window.sfm.play;
    p.simulate({}, 1);
    const hp = () => p.state()!.enemies[0].health;
    const h0 = hp();
    p.fire(1 / 60);
    p.simulate({}, 0.06);
    const first = h0 - hp();
    p.simulate({}, 0.12);
    return { first, both: h0 - hp() };
  });
  expect(dual.first).toBeGreaterThan(0);
  expect(dual.both).toBeGreaterThan(dual.first);
});

test('a thrown weapon throws its own picture, uses its own ammunition, and what it threw can be picked up again', async ({ page }) => {
  await arena(page, 'Thrown', { weapons: { throwing_rock: { archery: { recover: 100 } } } });
  await play(page);
  await give(page, 'throwing_rock');
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(6.5, 8.5);
    p.face(0, -0.1);
    const rocks0 = p.state()!.reserve.rocks;
    p.simulate({ fire: true }, 0.6);
    const drawFrame = p.state()!.viewFrame;
    const thrown = p.simulate({ fire: false }, 1 / 60);
    const flying = thrown.shotsFlying[0];
    p.simulate({}, 0.1);
    const flying2 = p.state()!.shotsFlying[0];
    p.simulate({}, 3);
    const lying = p.state()!.pickups.filter((k) => k.type === 'ammo_rocks' && !k.taken);
    return { rocks0, drawFrame, flying, flying2, lying, rocks1: p.state()!.reserve.rocks };
  });
  expect(r.drawFrame).toMatch(/^throwing_rock\/draw/);
  expect(r.flying).toMatchObject({ weapon: 'throwing_rock', picture: 'thrown_throwing_rock_0' });
  expect(r.lying.length).toBe(1);
  // Walk to where it lies: one rock back.
  const back = await page.evaluate(
    ([x, y]) => {
      const p = window.sfm.play;
      const before = p.state()!.reserve.rocks;
      p.teleport(x as number, y as number);
      p.simulate({}, 0.3);
      return { before, after: p.state()!.reserve.rocks };
    },
    [r.lying[0].x, r.lying[0].y] as const,
  );
  expect(back.after).toBe(back.before! + 1);
  // The star turns as it flies (two pictures).
  await give(page, 'throwing_star');
  const star = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(6.5, 8.5);
    p.face(0, 0);
    const pics = new Set<string>();
    p.fire(1 / 60);
    for (let i = 0; i < 8; i++) {
      const s = p.simulate({}, 1 / 30).shotsFlying[0];
      if (s?.picture) pics.add(s.picture);
    }
    return [...pics].sort();
  });
  expect(star).toEqual(['thrown_throwing_star_0', 'thrown_throwing_star_1']);
});

// WPN-21: the slings shoot the same rocks a thrown rock is, but have no landing picture of their own:
// their stone used to vanish. Now it lies as a rocks pick-up, and gives one rock back.
test('a slingshot stone lands as a rocks pick-up, as a thrown rock does', async ({ page }) => {
  const errors = collectErrors(page);
  const recover = { archery: { recover: 100 } };
  await arena(page, 'Slings', { weapons: { wooden_slingshot: recover, hunting_slingshot: recover, shepherds_sling: recover } });
  await play(page);
  for (const sling of ['wooden_slingshot', 'hunting_slingshot', 'shepherds_sling']) {
    await give(page, sling);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      for (const k of p.state()!.pickups) if (k.type === 'ammo_rocks' && !k.taken) p.teleport(k.x, k.y);
      p.simulate({}, 0.3);
      p.teleport(6.5, 8.5);
      p.face(0, -0.1);
      p.simulate({ fire: true }, 0.6);
      p.simulate({ fire: false }, 1 / 60);
      p.simulate({}, 3);
      const lying = p.state()!.pickups.filter((k) => k.type === 'ammo_rocks' && !k.taken);
      return { lying, rocks: p.state()!.reserve.rocks };
    });
    expect(r.lying.length, sling).toBe(1);
    const back = await page.evaluate(
      ([x, y]) => {
        const p = window.sfm.play;
        p.teleport(x as number, y as number);
        p.simulate({}, 0.3);
        return p.state()!.reserve.rocks;
      },
      [r.lying[0].x, r.lying[0].y] as const,
    );
    expect(back, sling).toBe(r.rocks! + 1);
  }
  expect(errors).toEqual([]);
});

test('pack weapon and ammunition pickups: taken, selected with number keys and the wheel, and their ammunition counted', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Pickups');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(8, 8, 'weapon_compact_pistol' as never);
    sfm.placeThing(9, 8, 'ammo_revolver' as never);
    sfm.placeThing(10, 8, 'weapon_flint_javelin' as never);
    sfm.placeThing(11, 8, 'ammo_javelins' as never);
    sfm.placeThing(12, 8, 'weapon_kukri' as never);
  });
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity === 'error'))).toEqual([]);
  await play(page);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    const s0 = p.state()!;
    const steps: { x: number; owned: string[]; weapon: string; reserve: Record<string, number> }[] = [];
    for (const x of [8.5, 9.5, 10.5, 11.5, 12.5]) {
      p.teleport(x, 8.5);
      const s = p.simulate({}, 0.4);
      steps.push({ x, owned: s.owned, weapon: s.weapon, reserve: { ...s.reserve } });
    }
    // Number keys: 2 goes through the pistols (the pistol, then the compact pistol).
    const slots: string[] = [];
    for (let i = 0; i < 3; i++) {
      p.slot(2);
      slots.push(p.simulate({}, 0.4).weapon);
    }
    // The wheel / Q: the next weapon.
    const before = p.state()!.weapon;
    const next = p.simulate({ cycle: 1 }, 0.4).weapon;
    return { s0: { owned: s0.owned, reserve: s0.reserve }, steps, slots, before, next };
  });
  expect(r.steps[0].owned).toContain('compact_pistol');
  expect(r.steps[0].weapon).toBe('compact_pistol');
  expect(r.steps[1].reserve.heavy).toBeGreaterThan(r.steps[0].reserve.heavy);
  expect(r.steps[2].owned).toContain('flint_javelin');
  expect(r.steps[2].reserve.javelins).toBeGreaterThan(0);
  expect(r.steps[3].reserve.javelins).toBeGreaterThan(r.steps[2].reserve.javelins);
  expect(r.steps[4].owned).toContain('kukri');
  expect(new Set(r.slots)).toEqual(new Set(['pistol', 'compact_pistol']));
  expect(r.next).not.toBe(r.before);
  // The HUD shows the pack weapon in its slot.
  await page.evaluate(() => window.sfm.play.slot(2));
  await page.evaluate(() => window.sfm.play.simulate({}, 0.4));
  await expect(page.getByTestId('play-slot-2')).toHaveAttribute('aria-label', /Compact pistol/i);
  expect(errors).toEqual([]);
});

const CLASSIC_AMMO = ['arrows', 'bolts', 'bullets', 'cells', 'grenades', 'heavy', 'rockets', 'shells'];

test('spare ammunition lists a thrown kind only when a weapon uses it or some is carried; backpacks and max ammo give only what the player can use', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await arena(page, 'Ammo kinds');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(8, 8, 'power_backpack' as never);
    sfm.placeThing(10, 8, 'ammo_all');
    sfm.placeThing(12, 8, 'ammo_javelins' as never);
    sfm.placeThing(14, 8, 'ammo_all');
  });
  await play(page);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    const kinds = () => {
      const s = p.state()!;
      return { reserve: Object.keys(s.reserve).sort(), max: Object.keys(s.maxAmmo).sort(), javelins: s.reserve.javelins };
    };
    const at = (x: number) => {
      p.teleport(x, 8.5);
      p.simulate({}, 0.4);
      return kinds();
    };
    const start = kinds();
    const backpack = at(8.5);
    const maxAmmo = at(10.5);
    // A box of javelins with no weapon for them: carried, so listed.
    const javelins = at(12.5);
    p.give('throwing_rock' as never);
    p.setReserve('rocks', 0);
    const rockEmpty = kinds();
    // Max ammo now fills the rocks (a weapon uses them), not the javelins (none does).
    const max2 = at(14.5);
    const s = p.state()!;
    return {
      start,
      backpack,
      maxAmmo,
      javelins,
      rockEmpty,
      max2,
      rocks: s.reserve.rocks,
      maxRocks: s.maxAmmo.rocks,
      taken: s.pickups.filter((k) => k.taken).length,
    };
  });
  expect(r.taken).toBe(4);
  expect(r.start.reserve).toEqual(CLASSIC_AMMO);
  expect(r.start.max).toEqual(CLASSIC_AMMO);
  expect(r.backpack.reserve).toEqual(CLASSIC_AMMO);
  expect(r.maxAmmo.reserve).toEqual(CLASSIC_AMMO);
  expect(r.javelins.reserve).toEqual([...CLASSIC_AMMO, 'javelins'].sort());
  expect(r.javelins.javelins).toBeGreaterThan(0);
  expect(r.rockEmpty.reserve).toEqual([...CLASSIC_AMMO, 'javelins', 'rocks'].sort());
  expect(r.max2.javelins).toBe(r.javelins.javelins);
  expect(r.rocks).toBe(r.maxRocks);
  // The HUD and the inventory count the rocks.
  const held = await page.evaluate(() => window.sfm.play.simulate({ weapon: 'throwing_rock' as never }, 1).reserve.rocks);
  await expect(page.getByTestId('play-reserve')).toHaveText(`/ ${held}`);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-inventory-open').click();
  await expect(page.getByTestId('inv-weapon-throwing_rock')).toContainText(`${held} rocks`);
  await expect(page.getByTestId('play-inventory')).not.toContainText('undefined');
  expect(errors).toEqual([]);
});

test('pack weapons are kept by a quick save and a saved project, and a game can start with one', async ({ page }) => {
  await arena(page, 'Saving', { weapons: { compact_pistol: { start: true, damage: 33 } } });
  await page.evaluate(() => window.sfm.placeThing(10, 8, 'weapon_kukri' as never));
  await play(page);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    const s0 = p.state()!;
    p.give('flint_javelin' as never);
    p.simulate({ weapon: 'flint_javelin' as never }, 0.5);
    p.quickSave();
    p.simulate({ weapon: 'compact_pistol' as never }, 0.5);
    p.setReserve('javelins', 0);
    const loaded = p.quickLoad()!;
    return { start: s0.owned, startWeapon: s0.weapon, loaded: { owned: loaded.owned, weapon: loaded.weapon, javelins: loaded.reserve.javelins } };
  });
  expect(r.start).toContain('compact_pistol');
  expect(r.startWeapon).toBe('pistol');
  expect(r.loaded.owned).toContain('flint_javelin');
  expect(r.loaded.weapon).toBe('flint_javelin');
  expect(r.loaded.javelins).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => window.sfm.play.simulate({}, 0.1).viewFrameLoaded)).toBe(true);
  // The project, saved and opened again after a reload: its pack pickup and pack weapon numbers are kept.
  const id = await page.evaluate(async () => {
    window.sfm.play.stop();
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  const again = await page.evaluate(async (id) => {
    await window.sfm.openProject(id);
    const sfm = window.sfm;
    return {
      things: sfm.things().map((t) => t.type),
      pistol: sfm.gameSettings().weapons.compact_pistol,
      listed: sfm.weapons('compact pistol')[0]?.numbers,
    };
  }, id);
  expect(again.things).toContain('weapon_kukri');
  expect(again.pistol).toMatchObject({ start: true, damage: 33 });
  expect(again.listed).toMatchObject({ start: true, damage: 33 });
});

test('an exported web game carries only the pack weapons it uses, and they work offline', async ({ page, browser }) => {
  test.setTimeout(420_000);
  const out = mkdtempSync(join(tmpdir(), 'sfm-library-'));
  try {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Library export', 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(8, 8, 'weapon_burst_rifle' as never);
      sfm.setGameSettings({ weapons: { kukri: { start: true } } } as never);
    });
    await page.getByTestId('export-button').click();
    await expect(page.getByTestId('export-dialog')).toBeVisible();
    await page.getByTestId('export-platform-html').click();
    await expect(page.getByTestId('export-size')).toBeVisible({ timeout: 60_000 });
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 300_000 }), page.getByTestId('export-go').click()]);
    const file = join(out, download.suggestedFilename());
    await download.saveAs(file);
    const size = readFileSync(file).length;
    console.log(`[library] export ${(size / 1024 / 1024).toFixed(2)} MB`);

    const ctx = await browser.newContext();
    await ctx.setOffline(true);
    const net: string[] = [];
    await ctx.route(/^(https?|wss?|ftp):/, (r) => {
      net.push(r.request().url());
      return r.abort();
    });
    const game = await ctx.newPage();
    const errors = collectErrors(game);
    await game.goto(pathToFileURL(file).href);
    await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 120_000 });
    await game.getByTestId('title-new').click();
    await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
    const r = await game.evaluate(async () => {
      const p = window.sfm.play;
      p.holdTime(true);
      const s0 = p.state()!;
      p.teleport(8.5, 8.5);
      const took = p.simulate({}, 0.6);
      const rifle = { weapon: took.weapon, frame: p.fire(2 / 60).viewFrame, loaded: p.state()!.viewFrameLoaded };
      p.simulate({ weapon: 'kukri' as never }, 0.6);
      const knife = { frame: p.fire(1 / 60).viewFrame, loaded: p.state()!.viewFrameLoaded };
      // A pack weapon this game never gives: left out of the file, so its pictures are not there.
      p.give('compact_pistol' as never);
      p.simulate({ weapon: 'compact_pistol' as never }, 0.6);
      for (let i = 0; i < 50 && p.state()!.picturesLoading > 0; i++) await new Promise((ok) => setTimeout(ok, 100));
      const never = p.simulate({}, 0.1);
      return { start: s0.owned, rifle, knife, never: { frame: never.viewFrame, loaded: never.viewFrameLoaded } };
    });
    expect(r.start).toContain('kukri');
    expect(r.rifle.weapon).toBe('burst_rifle');
    expect(r.rifle.frame).toMatch(/^burst_rifle\//);
    expect(r.rifle.loaded).toBe(true);
    expect(r.knife.frame).toMatch(/^kukri\//);
    expect(r.knife.loaded).toBe(true);
    expect(r.never.frame).toMatch(/^compact_pistol\//);
    expect(r.never.loaded).toBe(false);
    expect(net).toEqual([]);
    expect(errors.filter((e) => !/no weapon picture called/.test(e))).toEqual([]);
    await ctx.close();
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------ online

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
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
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

test('online: a guest picks up a pack weapon and the host takes its hits', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const hostErrors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Library online', 'empty');
    sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 }); // inside x 5…24, y 5…16
    sfm.placePlayerStart(6, 6, 0);
    // A compact pistol three cells south of the start, and a sturdy zombie further off.
    sfm.placeThing(6, 9, 'weapon_compact_pistol' as never);
    // A backpack on the way: a box of each kind the guest can use, no rocks or javelins.
    sfm.placeThing(6, 8, 'power_backpack' as never);
    sfm.placeThing(14, 12, 'enemy_zombie', { angle: 180, props: { ambush: true } });
    sfm.setGameSettings({
      multiplayer: { enabled: true, internet: false },
      weapons: { compact_pistol: { damage: 20 } },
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

  await page.waitForTimeout(1000);
  // Players are solid to each other, and with one player start the guest starts beside the host (COOP-1): the host
  // steps a cell west, out of the guest's way south (and further than the guest from the zombie, which goes for the guest).
  await page.evaluate(() => window.sfm.play.face(180));
  for (let i = 0; i < 40 && (await page.evaluate(() => window.sfm.play.state()!.x)) > 5.6; i++) {
    await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 0.05));
    await page.waitForTimeout(60);
  }
  await guest.evaluate(() => window.sfm.play.face(90));
  for (let i = 0; i < 40 && (await guest.evaluate(() => window.sfm.play.state()!.y)) < 9.4; i++) {
    await guest.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 0.05));
    await guest.waitForTimeout(120);
  }
  await expect
    .poll(async () => (await guest.evaluate(() => window.sfm.play.state()!.owned as string[])).includes('compact_pistol'), { timeout: 15_000 })
    .toBe(true);
  await expect.poll(() => guest.evaluate(() => window.sfm.play.state()!.maxAmmo.bullets), { timeout: 15_000 }).toBeGreaterThan(400);
  expect(Object.keys(await guest.evaluate(() => window.sfm.play.state()!.reserve)).sort()).toEqual(CLASSIC_AMMO);
  await guest.evaluate(() => window.sfm.play.simulate({ weapon: 'compact_pistol' as never }, 0.5));
  await expect.poll(() => guest.evaluate(() => window.sfm.play.simulate({}, 0.05).viewFrameLoaded), { timeout: 15_000 }).toBe(true);

  const zombie = async () => (await page.evaluate(() => window.sfm.play.state()!.enemies[0]))!;
  const z0 = await zombie();
  const g = await guest.evaluate(() => window.sfm.play.face(0));
  await page.evaluate(([id, x, y]) => window.sfm.play.moveEnemy(id as string, x as number, y as number), [z0.id, g.x + 4, g.y] as const);
  await page.waitForTimeout(800);
  const before = (await zombie()).health;
  const fired = await guest.evaluate(() => {
    const p = window.sfm.play;
    const s = p.fire(1 / 60);
    return { weapon: s.weapon, frame: s.viewFrame };
  });
  expect(fired.weapon).toBe('compact_pistol');
  expect(fired.frame).toMatch(/^compact_pistol\//);
  await expect.poll(async () => (await zombie()).health, { timeout: 10_000 }).toBeLessThan(before);
  const damage = before - (await zombie()).health;
  // The pack pistol's 20 (±10%, a critical hit aside), not the pistol's 14.
  expect(damage).toBeGreaterThanOrEqual(17);
  expect(hostErrors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});

// ------------------------------------------------------------ the sweep: every weapon in the packs

const PACKS = resolve('src/assets/builtin/weapons/packs');
/** Every weapon id in the pack files, with its pack (the app may still leave some out: the sweep reports those). */
const PACK_WEAPONS = readdirSync(PACKS)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .flatMap((f) => Object.keys((JSON.parse(readFileSync(join(PACKS, f), 'utf8')) as { weapons?: object }).weapons ?? {}).map((id) => ({ id, pack: f })));

test('the sweep: every weapon in the packs is given, used, hurts, and shows its own pictures', async ({ page }) => {
  test.setTimeout(900_000);
  const errors = collectErrors(page);
  const out: { id: string; pack: string; ok: boolean; problems: string[]; hurt?: number; frame?: string | null }[] = [];
  const known = new Set<string>();
  const BATCH = 20;
  for (let b = 0; b < PACK_WEAPONS.length; b += BATCH) {
    const batch = PACK_WEAPONS.slice(b, b + BATCH);
    await arena(page, `Sweep ${b / BATCH + 1}`, {
      player: { startAmmo: { bullets: 300, shells: 60, rockets: 30, heavy: 60, grenades: 30, cells: 300, arrows: 60, bolts: 40 } },
    });
    if (!known.size) for (const w of await page.evaluate(() => window.sfm.weapons())) known.add(w.id);
    await play(page);
    const here = batch.filter((w) => known.has(w.id));
    for (const w of batch) if (!known.has(w.id)) out.push({ ...w, ok: false, problems: ['left out of the weapon library (see the console warning)'] });
    await page.evaluate(
      (ids) => {
        for (const id of ids) window.sfm.play.give(id as never);
      },
      here.map((w) => w.id),
    );
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.picturesLoading), { timeout: 60_000 }).toBe(0);
    const results = await page.evaluate(
      (ids) => {
        const p = window.sfm.play;
        const info = new Map(window.sfm.weapons().map((w) => [w.id, w]));
        return ids.map((id) => {
          const w = info.get(id)!;
          const problems: string[] = [];
          p.setCondition(200, 100);
          const sel = p.simulate({ weapon: id as never }, 0.6);
          if (sel.weapon !== id) problems.push(`could not take it in hand (holding ${sel.weapon})`);
          const melee = w.kind === 'melee';
          const lob = w.base === 'grenade';
          p.teleport(6.5, 8.5);
          p.face(0, lob ? 0.12 : 0);
          const e = p.state()!.enemies[0];
          p.moveEnemy(e.id, 6.5 + (melee ? 1 : lob ? 3 : w.base === 'rocket' ? 7 : 4), 8.5);
          p.simulate({}, 1 / 60);
          const hp = () => p.state()!.enemies[0].health;
          const before = hp();
          const shots0 = p.state()!.shots;
          let st;
          const draws =
            ['bow', 'thrown'].includes(w.kind) && ['shortbow', 'longbow', 'recurve', 'compound', 'huntbow', 'fantasybow', 'crudebow'].includes(w.base);
          if (draws) {
            st = p.simulate({ fire: true }, 1.2);
            p.simulate({ fire: false }, 1 / 60);
          } else st = p.fire(w.spinUp ? 1.5 : 3 / 60);
          const frame = st.viewFrame;
          if (!frame?.startsWith(`${id}/`) || /\/idle$/.test(frame)) problems.push(`showed ${frame} while used`);
          if (!st.viewFrameLoaded) problems.push(`its picture ${frame} is not loaded`);
          p.simulate({}, 2);
          const hurt = before - hp();
          if (p.state()!.shots === shots0) problems.push('did not fire');
          if (!(hurt > 0)) problems.push('did not hurt the soldier in front');
          p.simulate({}, 1);
          return { id, problems, hurt, frame };
        });
      },
      here.map((w) => w.id),
    );
    for (const r of results) out.push({ ...r, pack: batch.find((w) => w.id === r.id)!.pack, ok: !r.problems.length });
    await page.evaluate(() => window.sfm.play.stop());
  }
  const dir = resolve(process.env.SFM_SWEEP_OUT || 'test-results/sweep');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'weapons.json'), `${JSON.stringify(out, null, 1)}\n`);
  const bad = out.filter((r) => !r.ok);
  console.log(`[library] sweep: ${out.length - bad.length} of ${out.length} weapons fine`);
  expect(bad.map((r) => `${r.id} (${r.pack}): ${r.problems.join('; ')}`)).toEqual([]);
  expect(out.length).toBe(PACK_WEAPONS.length);
  expect(errors).toEqual([]);
});
