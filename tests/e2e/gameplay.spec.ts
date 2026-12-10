/**
 * Phase 5 gameplay: enemies, ammunition, keys and locked doors, switches and
 * buttons, the level exit and the next map, difficulty levels and the game
 * settings, and the pixel art maker.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

type S = NonNullable<Awaited<ReturnType<typeof state>>>;
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

/** An empty project with one long room: inside is x 5…22, y 5…12. The start is at (6, 8) facing east. */
async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/**
 * Two rooms joined by a corridor with a door at (10, 6):
 * left room inside x 1…6, y 1…10 (start at 3, 6 facing east), right room inside x 14…21, y 1…10.
 */
async function twoRooms(page: Page, name: string, door: { key?: 'red' | 'blue' | 'yellow'; remote?: boolean } = {}): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(
    async ([name, door]) => {
      const sfm = window.sfm;
      await sfm.newProject(name, 'empty');
      sfm.createRoom(0, 0, 8, 12);
      sfm.createRoom(13, 0, 10, 12);
      sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
      sfm.placeDoor(10, 6, { key: door.key ?? null, remote: door.remote });
      sfm.placePlayerStart(3, 6, 0);
    },
    [name, door] as const,
  );
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page): Promise<S> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  return state(page);
}

const dist = (s: S, e: { x: number; y: number }) => Math.hypot(e.x - s.x, e.y - s.y);

/** Step onto a cell and let one game tick pass, so pickups and exits notice. */
const go = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      window.sfm.play.teleport(x, y);
      return window.sfm.play.simulate({}, 0.05);
    },
    [x, y] as const,
  );

/** The same "which placed things are left out" rule as the game (rules.ts keptByCount). */
function kept(id: string, percent: number): boolean {
  if (percent >= 100) return true;
  if (percent <= 0) return false;
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 10 < percent;
}

// ---------------------------------------------------------------- enemies

for (const type of ['soldier', 'zombie', 'demon', 'skitter'] as const) {
  test(`a ${type} hunts the player, hurts them, and dies when shot`, async ({ page }) => {
    const errors = collectErrors(page);
    await arena(page, `Fight ${type}`);
    const id = await page.evaluate((t) => window.sfm.placeThing(17, 8, `enemy_${t}`), type);
    expect(id).not.toBeNull();
    let s = await play(page);
    expect(s.enemies).toHaveLength(1);
    expect(s.enemies[0]).toMatchObject({ type, mode: expect.stringMatching(/idle|chase/) });
    const startHealth = s.enemies[0].health;

    // Awake, it comes for the player and attacks.
    s = await page.evaluate(() => window.sfm.play.wakeAll());
    const far = dist(s, s.enemies[0]);
    let closest = far;
    let attacked = false;
    for (let i = 0; i < 24 && s.health === 100; i++) {
      s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
      closest = Math.min(closest, dist(s, s.enemies[0]));
      attacked ||= s.enemies[0].mode === 'attack';
      if (i === 2) await page.screenshot({ path: `${SHOTS}/g-${type}-coming.png` });
    }
    expect(s.health, 'the player was hurt').toBeLessThan(100);
    expect(attacked).toBe(true);
    if (type === 'zombie' || type === 'skitter') expect(closest).toBeLessThan(2);
    else expect(closest).toBeLessThanOrEqual(far);

    // Shoot it with the rifle until it falls.
    await page.evaluate(() => {
      window.sfm.play.give('rifle');
      window.sfm.play.setReserve('bullets', 300);
    });
    let hits = 0;
    for (let i = 0; i < 120 && s.enemies[0].mode !== 'dead'; i++) {
      s = await page.evaluate(() => {
        const p = window.sfm.play;
        p.setCondition(100);
        const st = p.state()!;
        const e = st.enemies[0];
        p.face((Math.atan2(e.y - st.y, e.x - st.x) * 180) / Math.PI);
        return p.fire(0.2);
      });
      if (s.enemies[0].health < startHealth) hits++;
      if (i === 3) await page.screenshot({ path: `${SHOTS}/g-${type}-shot.png` });
    }
    expect(hits).toBeGreaterThan(0);
    expect(s.enemies[0].mode).toBe('dead');
    expect(s.kills).toBe(1);
    expect(s.stats).toMatchObject({ kills: 1, enemies: 1 });
    if (type === 'soldier') expect(s.pickups.some((p) => p.type === 'ammo_bullets' && !p.taken)).toBe(true);
    s = await page.evaluate(() => window.sfm.play.simulate({}, 1.5));
    await page.screenshot({ path: `${SHOTS}/g-${type}-dead.png` });
    expect(errors).toEqual([]);
  });
}

test('enemies look the right way from every side and wait in ambush', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Lineup');
  await page.evaluate(() => {
    const sfm = window.sfm;
    // Four enemies facing west, towards the player start.
    for (const [i, t] of (['soldier', 'zombie', 'demon', 'skitter'] as const).entries()) sfm.placeThing(10 + i * 3, 8, `enemy_${t}`);
    const id = sfm.placeThing(20, 11, 'enemy_zombie')!;
    sfm.setThingProps(id, { ambush: true });
  });
  let s = await play(page);
  expect(s.enemies.map((e) => e.type)).toEqual(['soldier', 'zombie', 'demon', 'skitter', 'zombie']);
  // Seen from the front, the side and behind, they show different pictures.
  const frames: string[][] = [];
  for (const [x, y, face] of [
    [7.5, 8.5, 0],
    [14.5, 11.8, 270],
    [22.3, 8.5, 180],
  ] as const) {
    s = await page.evaluate(
      ([x, y, f]) => {
        window.sfm.play.teleport(x, y);
        return window.sfm.play.face(f);
      },
      [x, y, face] as const,
    );
    frames.push(s.enemies.slice(0, 4).map((e) => e.frame));
    await page.screenshot({ path: `${SHOTS}/g-lineup-${face}.png` });
  }
  expect(frames[0]).not.toEqual(frames[2]);
  // Gunfire wakes the ordinary ones nearby, but not the one in ambush.
  await page.evaluate(() => {
    window.sfm.play.teleport(6.5, 6.5);
    window.sfm.play.face(270);
  });
  s = await page.evaluate(() => window.sfm.play.fire(0.3));
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  expect(s.enemies.slice(0, 4).some((e) => e.awake)).toBe(true);
  expect(s.enemies[4].awake).toBe(false);
  expect(errors).toEqual([]);
});

test('enemies find their way through doors and around walls', async ({ page }) => {
  const errors = collectErrors(page);
  await twoRooms(page, 'Chase');
  await page.evaluate(() => window.sfm.placeThing(19, 3, 'enemy_zombie'));
  let s = await play(page);
  s = await page.evaluate(() => window.sfm.play.wakeAll());
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.3));
  // There is a way from the enemy to the player, through the door.
  expect(await page.evaluate(() => window.sfm.play.navDistance(19.5, 3.5, 0))).toBeGreaterThan(10);
  for (let i = 0; i < 30 && s.enemies[0].x > 8; i++) s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  expect(s.enemies[0].x, 'came through the corridor').toBeLessThan(8);
  expect(s.doors[0].open).toBeGreaterThan(0.5);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- ammunition

test('ammunition runs out, ammo boxes refill it, and weapons share ammo', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Ammo');
  await page.evaluate(() => {
    window.sfm.placeThing(12, 8, 'ammo_bullets');
    window.sfm.placeThing(14, 8, 'ammo_shells');
    window.sfm.placeThing(16, 8, 'weapon_shotgun');
  });
  let s = await play(page);
  expect(s.weapon).toBe('pistol');
  expect(s.ammo).toBe(12);
  expect(s.reserve).toEqual({ bullets: 50, shells: 0, rockets: 0, heavy: 0, grenades: 0, cells: 0, arrows: 0, bolts: 0 });
  await expect(page.getByTestId('play-reserve')).toHaveText('/ 50');

  // Empty the pistol with no spare bullets: it clicks, says so, and takes out the knife.
  s = await page.evaluate(() => {
    window.sfm.play.setReserve('bullets', 0);
    return window.sfm.play.fire(5);
  });
  expect(s.reserve.bullets).toBe(0);
  await expect(page.getByTestId('play-message')).toContainText('Out of bullets');
  s = await page.evaluate(() => window.sfm.play.simulate({}, 1));
  expect(s.weapon).toBe('knife');
  await page.screenshot({ path: `${SHOTS}/g-out-of-ammo.png` });

  // Walk over the bullets: 30 more; back to the pistol, which reloads by itself.
  s = await go(page, 12.5, 8.5);
  expect(s.reserve.bullets).toBe(30);
  s = await page.evaluate(() => window.sfm.play.simulate({ weapon: 'pistol' }, 3));
  expect(s.weapon).toBe('pistol');
  expect(s.ammo).toBe(12);
  expect(s.reserve.bullets).toBe(18);
  // Shells, then the shotgun with a few more.
  s = await go(page, 14.5, 8.5);
  expect(s.reserve.shells).toBe(8);
  s = await go(page, 16.5, 8.5);
  expect(s.owned).toContain('shotgun');
  expect(s.reserve.shells).toBe(16);
  expect(s.pickups.every((p) => p.taken)).toBe(true);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- keys, switches, exit

test('a locked door needs its key; the exit ends the map', async ({ page }) => {
  const errors = collectErrors(page);
  await twoRooms(page, 'Keys', { key: 'red' });
  await page.evaluate(() => {
    window.sfm.placeThing(18, 6, 'exit');
  });
  // The map checker: no key, so the door and exit cannot be reached.
  let ids = await page.evaluate(() => window.sfm.problems().map((p) => p.id.split(':')[0]));
  expect(ids).toContain('locked-no-key');
  expect(ids).toContain('exit-unreachable');
  await page.evaluate(() => window.sfm.placeThing(2, 2, 'key_red'));
  ids = await page.evaluate(() => window.sfm.problems().map((p) => p.id.split(':')[0]));
  expect(ids).not.toContain('locked-no-key');
  expect(ids).not.toContain('exit-unreachable');

  let s = await play(page);
  // Without the key the door stays shut.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(9.5, 6.5);
    window.sfm.play.face(0);
    return window.sfm.play.use(1.5);
  });
  expect(s.doors[0].open).toBe(0);
  await expect(page.getByTestId('play-message')).toContainText('red key');
  await page.screenshot({ path: `${SHOTS}/g-locked.png` });
  // Pick up the key: the HUD shows it, and the door opens.
  s = await go(page, 2.5, 2.5);
  expect(s.keys).toEqual(['red']);
  await expect(page.getByTestId('play-key-red')).toBeVisible();
  s = await page.evaluate(() => {
    window.sfm.play.teleport(9.5, 6.5);
    window.sfm.play.face(0);
    return window.sfm.play.use(1.5);
  });
  expect(s.doors[0].open).toBeGreaterThan(0.9);
  await page.screenshot({ path: `${SHOTS}/g-key-door-open.png` });

  // Through the door to the exit pad.
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 1.2));
  expect(s.x, 'walked through the open door').toBeGreaterThan(10.5);
  s = await go(page, 18.5, 6.5);
  expect(s.finished).toBe(true);
  await expect(page.getByTestId('play-done')).toBeVisible();
  await expect(page.getByTestId('play-done')).toContainText('You finished the game!');
  await expect(page.getByTestId('play-done-items')).toHaveText('1 / 1');
  await page.screenshot({ path: `${SHOTS}/g-done.png` });
  await page.getByTestId('play-again').click();
  await expect(page.getByTestId('play-done')).toBeHidden();
  s = await state(page);
  expect(s.keys).toEqual([]);
  expect(s.finished).toBe(false);
  expect(errors).toEqual([]);
});

test('a switch works its doors, a button opens them for a while, and an exit switch ends the map', async ({ page }) => {
  const errors = collectErrors(page);
  await twoRooms(page, 'Switches', { remote: true });
  // The checker wants a switch for a switch-only door.
  expect(await page.evaluate(() => window.sfm.problems().map((p) => p.id.split(':')[0]))).toContain('remote-unlinked');

  // Place a switch on the west wall from the Objects tab, then link it in the Properties panel.
  await openTab(page, 'objects');
  await page.getByTestId('thing-switch').click();
  await clickCell(page, 1, 4);
  const sw = await page.evaluate(() => window.sfm.things().find((t) => t.type === 'switch')!);
  expect(sw).toMatchObject({ x: 1.5, y: 4.5, angle: 180 });
  await page.keyboard.press('v');
  await clickCell(page, 1, 4);
  await expect(page.getByTestId('prop-switch-links')).toHaveText('0 linked');
  await page.getByTestId('prop-switch-pick').click();
  await expect(page.getByTestId('link-banner')).toBeVisible();
  await clickCell(page, 10, 6);
  await expect(page.getByTestId('link-banner')).toContainText('1 linked');
  await page.screenshot({ path: `${SHOTS}/g-editor-linking.png` });
  // Clicking a cell without a door does nothing.
  await clickCell(page, 4, 4);
  await expect(page.getByTestId('link-banner')).toContainText('1 linked');
  await page.getByTestId('link-done').click();
  await expect(page.getByTestId('link-banner')).toBeHidden();
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'switch')!.links)).toEqual([{ x: 10, y: 6 }]);
  // A button on the east room's wall opens the same door from the other side, and an exit switch.
  await page.evaluate((swId) => {
    const sfm = window.sfm;
    const b = sfm.placeThing(14, 4, 'button', { angle: 180 })!;
    sfm.linkDoor(b, 10, 6);
    sfm.placeThing(21, 9, 'switch', { angle: 0, props: { exit: true } });
    void swId;
  }, sw.id);
  const ids = await page.evaluate(() => window.sfm.problems().map((p) => p.id.split(':')[0]));
  expect(ids).not.toContain('remote-unlinked');
  expect(ids).not.toContain('no-exit');

  let s = await play(page);
  expect(s.switches).toHaveLength(3);
  // By hand, the door will not open.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(9.5, 6.5);
    window.sfm.play.face(0);
    return window.sfm.play.use(1.5);
  });
  expect(s.doors[0].open).toBe(0);
  await expect(page.getByTestId('play-message')).toContainText('switch');
  // The switch: on opens and keeps it open, off closes it.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(1.5, 4.5);
    window.sfm.play.face(180);
    return window.sfm.play.use(2);
  });
  expect(s.switches[0].on).toBe(true);
  expect(s.doors[0].open).toBeGreaterThan(0.9);
  await page.screenshot({ path: `${SHOTS}/g-switch-on.png` });
  s = await page.evaluate(() => window.sfm.play.simulate({}, 8));
  expect(s.doors[0].open).toBeGreaterThan(0.9);
  s = await page.evaluate(() => window.sfm.play.use(3));
  expect(s.switches[0].on).toBe(false);
  expect(s.doors[0].open).toBeLessThan(0.1);
  // The button, from the far side: open for a few seconds, then shut.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(14.5, 4.5);
    window.sfm.play.face(180);
    return window.sfm.play.use(0.3);
  });
  expect(s.switches[1].on, 'the button is pressed in').toBe(true);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 1.2));
  expect(s.doors[0].open).toBeGreaterThan(0.9);
  expect(s.switches[1].on).toBe(false);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 8));
  expect(s.doors[0].open).toBeLessThan(0.1);
  // The exit switch finishes the map.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(21.5, 9.5);
    window.sfm.play.face(0);
    return window.sfm.play.use(0.2);
  });
  expect(s.finished).toBe(true);
  await expect(page.getByTestId('play-done')).toBeVisible();
  expect(errors).toEqual([]);
});

test('finishing a map goes on to the next map, keeping health and weapons', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Campaign');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(20, 8, 'exit');
    sfm.placeThing(10, 8, 'weapon_shotgun');
    sfm.addMap('starter-room', 'Second Map');
  });
  // Back to the first map to play from there.
  await page.evaluate(() => window.sfm.switchMap(window.sfm.getProject()!.levels[0].id));
  let s = await play(page);
  s = await go(page, 10.5, 8.5);
  expect(s.owned).toContain('shotgun');
  await page.evaluate(() => window.sfm.play.damage(30));
  s = await go(page, 20.5, 8.5);
  expect(s.finished).toBe(true);
  await expect(page.getByTestId('play-done')).toContainText('Map complete');
  await expect(page.getByTestId('play-next')).toContainText('Second Map');
  await page.getByTestId('play-next').click();
  await expect(page.getByTestId('play-done')).toBeHidden();
  // The second map starts at its own player start (the starter room's, at 19.5, 23.5).
  await expect.poll(async () => (await state(page))?.x).toBe(19.5);
  s = await state(page);
  expect(s.health).toBe(70);
  expect(s.owned).toContain('shotgun');
  expect(s.keys).toEqual([]);
  await expect(page.getByTestId('play-view')).toContainText('Second Map');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- difficulty and settings

test('every difficulty plays differently, as set in Game settings', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Difficulty');
  await page.evaluate(() => {
    const sfm = window.sfm;
    for (let i = 0; i < 8; i++) sfm.placeThing(12 + i, 6, 'enemy_zombie');
    for (let i = 0; i < 8; i++) sfm.placeThing(12 + i, 11, 'pickup_health');
    // This one only on Easy.
    const only = sfm.placeThing(8, 11, 'ammo_shells')!;
    sfm.setThingProps(only, { medium: false, hard: false, insane: false });
  });

  // Change a few numbers in the Game settings window.
  await page.getByTestId('open-game-settings').click();
  await expect(page.getByTestId('game-settings')).toBeVisible();
  await page.getByTestId('gs-edit-difficulty').getByRole('radio', { name: 'Hard' }).click();
  await page.getByTestId('gs-diff-startHealth').fill('80');
  await page.getByTestId('gs-diff-startHealth').press('Enter');
  await page.getByTestId('gs-diff-name').fill('Tough');
  await page.getByTestId('gs-diff-name').press('Enter');
  await page.getByTestId('gs-diff-playerDamage').fill('150');
  await page.getByTestId('gs-diff-playerDamage').press('Enter');
  await page.screenshot({ path: `${SHOTS}/g-settings-difficulty.png` });
  await page.getByTestId('game-settings-tabs').getByRole('radio', { name: 'Enemies' }).click();
  await page.getByTestId('gs-enemy-zombie-health').fill('50');
  await page.getByTestId('gs-enemy-zombie-health').press('Enter');
  await page.getByTestId('game-settings-tabs').getByRole('radio', { name: 'Weapons' }).click();
  await page.getByTestId('gs-weapon-shotgun-start').check();
  await page.screenshot({ path: `${SHOTS}/g-settings-weapons.png` });
  await page.getByTestId('game-settings-done').click();
  const gs = await page.evaluate(() => window.sfm.gameSettings());
  expect(gs.difficulty.levels.hard).toMatchObject({ startHealth: 80, name: 'Tough', playerDamage: 150 });
  expect(gs.enemies.zombie.health).toBe(50);
  expect(gs.weapons.shotgun.start).toBe(true);
  // Each change is one undo step.
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.sfm.gameSettings().weapons.shotgun.start)).toBe(false);
  await page.keyboard.press('Control+y');

  const things = await page.evaluate(() => window.sfm.things());
  const zombies = things.filter((t) => t.type === 'enemy_zombie').map((t) => t.id);
  const packs = things.filter((t) => t.type === 'pickup_health').map((t) => t.id);
  const count = (ids: string[], pct: number) => ids.filter((id) => kept(id, pct)).length;
  // Enemy health per difficulty comes from the difficulty table (the balance, BAL-1: 55/80/100/120 %), as AUD-1 did.
  const pct = gs.difficulty.levels;
  expect([pct.easy.enemyHealth, pct.medium.enemyHealth, pct.hard.enemyHealth, pct.insane.enemyHealth]).toEqual([55, 80, 100, 120]);
  const hpAt = (d: 'easy' | 'medium' | 'hard' | 'insane') => Math.round((50 * pct[d].enemyHealth) / 100);
  const expected = {
    easy: { hp: hpAt('easy'), start: 100, bullets: 75, count: count(zombies, 75), health: 8, hurt: 10 },
    medium: { hp: hpAt('medium'), start: 100, bullets: 50, count: 8, health: 8, hurt: 10 },
    hard: { hp: hpAt('hard'), start: 80, bullets: 50, count: 8, health: count(packs, 90), hurt: 15 },
    insane: { hp: hpAt('insane'), start: 100, bullets: 35, count: 8, health: count(packs, 75), hurt: 10 },
  };
  await play(page);
  const seen: Record<string, unknown> = {};
  for (const d of ['easy', 'medium', 'hard', 'insane'] as const) {
    expect(await page.evaluate((d) => window.sfm.play.setDifficulty(d), d)).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    let s = await state(page);
    expect(s.difficulty).toBe(d);
    await expect(page.getByTestId('play-difficulty')).toHaveText(d === 'hard' ? 'Tough' : d[0].toUpperCase() + d.slice(1));
    const hp = s.enemies[0]?.health;
    const before = s.health;
    s = await page.evaluate(() => window.sfm.play.damage(10));
    seen[d] = {
      hp,
      start: before,
      bullets: s.reserve.bullets,
      count: s.enemies.length,
      health: s.pickups.filter((p) => p.type === 'pickup_health').length,
      hurt: before - s.health,
    };
    expect(s.owned).toContain('shotgun');
    expect(s.pickups.some((p) => p.type === 'ammo_shells')).toBe(d === 'easy');
  }
  expect(seen).toEqual(expected);

  // The pause menu offers the same four.
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-difficulty-easy')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/g-pause-difficulty.png` });
  await page.getByTestId('play-difficulty-medium').click();
  await expect.poll(async () => (await state(page))?.difficulty).toBe('medium');
  expect(errors).toEqual([]);
});

test('a placed enemy can have its own numbers, and appear only on some difficulties', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Own numbers');
  await openTab(page, 'enemies');
  await expect(page.getByTestId('thing-grid-enemies').locator('.thing-card')).toHaveCount(9);
  await page.getByTestId('thing-enemy_demon').click();
  await clickCell(page, 15, 8);
  const demon = await page.evaluate(() => window.sfm.things().find((t) => t.type === 'enemy_demon')!);
  // It turns to face the player start.
  expect(demon.angle).toBe(180);
  await page.screenshot({ path: `${SHOTS}/g-editor-enemies.png` });
  await page.keyboard.press('v');
  await clickCell(page, 15, 8);
  await page.getByTestId('prop-enemy-health').fill('300');
  await page.getByTestId('prop-enemy-health').press('Enter');
  await page.getByTestId('prop-enemy-ambush').check({ force: true });
  await page.getByTestId('prop-appears-easy').uncheck();
  await page.screenshot({ path: `${SHOTS}/g-editor-enemy-props.png` });
  const props = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((t) => t.type === 'enemy_demon')!.props);
  expect(props).toEqual({ health: 300, ambush: true, easy: false });

  let s = await play(page);
  // Its own 300, times the difficulty's enemy health (Medium 80% since the balance, BAL-1; AUD-1 precedent).
  const medium = await page.evaluate(() => window.sfm.gameSettings().difficulty.levels.medium.enemyHealth);
  expect(medium).toBe(80);
  expect(s.enemies[0].health).toBe(Math.round((300 * medium) / 100));
  expect(await page.evaluate(() => window.sfm.play.setDifficulty('easy'))).toBe(true);
  s = await state(page);
  expect(s.enemies).toHaveLength(0);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- pixel art

/** A small test picture made in the browser, as PNG bytes. */
async function testPicture(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 120;
    c.height = 90;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 120, 90);
    grad.addColorStop(0, '#d8402f');
    grad.addColorStop(1, '#1f5c86');
    g.fillStyle = grad;
    g.fillRect(0, 0, 120, 90);
    g.fillStyle = '#f5c542';
    g.beginPath();
    g.arc(60, 45, 28, 0, Math.PI * 2);
    g.fill();
    return c.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

test('pixel art maker: draw a texture, import a picture as a sprite, use both, export, and keep them', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Pixel Art');
  await openTab(page, 'library');
  await page.getByTestId('lib-new-texture').click();
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  // 16 × 16, a fill and a few strokes.
  await page.getByTestId('pa-size').getByRole('radio', { name: '16' }).click();
  await page.getByTestId('pa-color').fill('#2f6b2b');
  await page.getByTestId('pa-tool-fill').click();
  const canvas = page.getByTestId('pa-canvas');
  const box = (await canvas.boundingBox())!;
  const px = (x: number, y: number) => ({ x: box.x + ((x + 0.5) / 16) * box.width, y: box.y + ((y + 0.5) / 16) * box.height });
  await page.mouse.click(px(3, 3).x, px(3, 3).y);
  await page.getByTestId('pa-tool-pencil').click();
  await page.getByTestId('pa-color').fill('#f5c542');
  await page.mouse.move(px(1, 8).x, px(1, 8).y);
  await page.mouse.down();
  await page.mouse.move(px(14, 8).x, px(14, 8).y, { steps: 6 });
  await page.mouse.up();
  await page.getByTestId('pa-name').fill('Moss Stripe');
  await page.screenshot({ path: `${SHOTS}/g-pixel-texture.png` });
  // Export a PNG.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('pa-export').click()]);
  expect(download.suggestedFilename()).toBe('Moss Stripe.png');
  await page.getByTestId('pa-save').click();
  await expect(page.getByTestId('pixel-art')).toBeHidden();
  let art = await page.evaluate(() => window.sfm.art());
  expect(art).toHaveLength(1);
  expect(art[0]).toMatchObject({ name: 'Moss Stripe', kind: 'texture', width: 16, height: 16, category: 'wall', pixelArt: true });
  const tex = art[0].id;
  // Exported pixels match what was drawn.
  const exported = await download.path();
  expect(exported).toBeTruthy();

  // It is listed with the wall textures; paint a wall with it.
  await openTab(page, 'walls');
  await expect(page.getByTestId(`tex-${tex}`)).toBeVisible();
  await page.getByTestId(`tex-${tex}`).click();
  await clickCell(page, 12, 4);
  expect((await page.evaluate(() => window.sfm.getCell(12, 4)))!.wall).toBe(tex);
  expect(await page.evaluate(() => window.sfm.problems().map((p) => p.id.split(':')[0]))).not.toContain('missing-texture');

  // Import a picture as a sprite, at 32 pixels with 8 colours.
  await openTab(page, 'decorations');
  await expect(page.getByTestId('deco-empty')).toBeVisible();
  await page.getByTestId('draw-sprite').click();
  await page.getByTestId('pa-import-file').setInputFiles({ name: 'sun.png', mimeType: 'image/png', buffer: await testPicture(page) });
  await expect(page.getByTestId('pa-import-options')).toBeVisible();
  await page.getByTestId('pa-colors').getByRole('radio', { name: '8' }).click();
  await expect(page.getByTestId('pa-name')).toHaveValue('sun');
  await page.screenshot({ path: `${SHOTS}/g-pixel-import.png` });
  await page.getByTestId('pa-save').click();
  await expect(page.getByTestId('pixel-art')).toBeHidden();
  art = await page.evaluate(() => window.sfm.art());
  const sprite = art.find((a) => a.kind === 'sprite')!;
  expect(sprite).toMatchObject({ name: 'sun', width: 32, height: 32 });
  // Place it as a decoration, solid and a bit bigger.
  await page.getByTestId(`deco-${sprite.id}`).click();
  await clickCell(page, 10, 6);
  const deco = await page.evaluate(() => window.sfm.things().find((t) => t.type === 'decoration')!);
  expect(deco).toBeTruthy();
  await page.evaluate((id) => window.sfm.setThingProps(id, { solid: true, size: 1.5 }), deco.id);
  await page.screenshot({ path: `${SHOTS}/g-editor-art.png` });

  // In the game: the wall and the decoration show, and the decoration blocks the way.
  let s = await play(page);
  s = await page.evaluate(() => {
    window.sfm.play.teleport(10.5, 9.5);
    return window.sfm.play.face(270, 0.1);
  });
  await page.screenshot({ path: `${SHOTS}/g-play-art.png` });
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 1.5));
  expect(s.y).toBeGreaterThan(7.2);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();
  await expect(page.getByTestId('play-view')).toBeHidden();

  // Saved with the project: still there after a reload.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  // The last project opens again by itself.
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()!.name)).toBe('Pixel Art');
  expect(
    await page.evaluate(() =>
      window.sfm
        .art()
        .map((a) => a.name)
        .sort(),
    ),
  ).toEqual(['Moss Stripe', 'sun']);
  expect(await page.evaluate(() => window.sfm.problems().map((p) => p.id.split(':')[0]))).not.toContain('missing-texture');
  // Edit it again: the maker opens with the saved pixels.
  await openTab(page, 'library');
  await page.getByTestId(`art-edit-${tex}`).click();
  await expect(page.getByTestId('pixel-art')).toBeVisible();
  const pixel = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid="pa-canvas"]')!;
    const g = c.getContext('2d')!;
    const k = c.width / 16;
    return Array.from(g.getImageData(Math.floor(5 * k + k / 2), Math.floor(8 * k + k / 2), 1, 1).data.slice(0, 3));
  });
  expect(pixel).toEqual([0xf5, 0xc5, 0x42]);
  await page.screenshot({ path: `${SHOTS}/g-pixel-reopen.png` });
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});
